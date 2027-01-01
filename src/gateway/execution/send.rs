use super::*;
use provider::ProviderCredential;
use target_preparation::AttemptContext;

/// One step of the send classification: rotate to the next credential, or
/// end the credential loop with the given outcome.
pub(super) enum SendStep {
    Rotate,
    Completed(ProviderUpstreamResult),
    Failed(DispatchOutcome),
}

fn build_upstream_request(
    attempt: &AttemptContext<'_>,
    client: &reqwest::Client,
    endpoint: &reqwest::Url,
    credential_secret: Option<&str>,
    oauth_auth: Option<&provider_adapters::OAuthRequestAuth>,
    preparation: &provider_adapters::AdapterRequestPreparation,
    session_id: &str,
) -> Result<reqwest::RequestBuilder, String> {
    let provider = &attempt.provider;
    let mut request = client
        .post(endpoint.clone())
        .json(&attempt.upstream_body)
        .header("x-request-id", &attempt.scope.request_id);
    if attempt.adapter.wants_event_stream()
        || (attempt.scope.canonical_stream
            && attempt.upstream_protocol == UpstreamProtocol::GoogleGenerateContent)
    {
        request = request.header("Accept", "text/event-stream");
    }
    if attempt.upstream_protocol == UpstreamProtocol::Messages {
        request = request.header("anthropic-version", "2023-06-01");
    }
    request = provider_adapters::apply_custom_headers(request, &provider.custom_headers)?;
    request = attempt
        .adapter
        .apply_client_headers(request, &attempt.scope.client_headers);
    for (name, value) in &preparation.headers {
        request = request.header(name, value);
    }
    attempt.adapter.apply_upstream_request_auth(
        request,
        provider_adapters::UpstreamAuthContext {
            auth_type: &provider.auth_type,
            auth_header: provider.auth_header.as_deref(),
            secret: credential_secret,
            oauth_auth,
            session_id,
            protocol: attempt.upstream_protocol,
            model: Some(attempt.target_model),
        },
    )
}

/// Builds and sends the upstream request for one credential. The outcome
/// classification lives in `classify.rs`.
#[allow(clippy::too_many_arguments)]
pub(super) async fn send_request(
    attempt: &mut AttemptContext<'_>,
    failures: &mut TargetLoopFailures,
    log: &RequestLogPayload<'_>,
    live: &RequestLiveGuard,
    credential: &ProviderCredential,
    credential_secret: Option<&str>,
    oauth_auth: Option<&provider_adapters::OAuthRequestAuth>,
    preparation: provider_adapters::AdapterRequestPreparation,
) -> SendStep {
    let provider = &attempt.provider;
    let provider_id = &provider.id;
    let response = if provider_adapters::uses_local_transport(&provider.adapter_id) {
        // Adapter-owned transports (a local CLI process, or an HTTP protocol
        // the shared send path cannot express) synthesize an HTTP-shaped
        // response themselves, so the classification and streaming pipeline
        // below stays transport-agnostic. Rotation is pointless here: every
        // attempt would drive the same transport with the same inputs.
        match provider_adapters::send_local_upstream_request(
            &attempt.scope.services(),
            &provider.adapter_id,
            &attempt.upstream_body,
            attempt.target_model,
            &attempt.scope.request_id,
            attempt.scope.canonical_stream,
            attempt.scope.operational_settings.request_timeout,
            credential_secret,
            oauth_auth,
        )
        .await
        {
            Ok(response) => Ok(response),
            Err(error) => {
                failures.last_error =
                    format!("provider '{provider_id}' local transport failed: {error}");
                return SendStep::Failed(DispatchOutcome::TargetFailed);
            }
        }
    } else {
        let request = match build_upstream_request(
            attempt,
            &attempt.provider_http,
            &attempt.endpoint,
            credential_secret,
            oauth_auth,
            &preparation,
            &attempt.scope.adapter_session_id,
        ) {
            Ok(request) => request,
            Err(error) => {
                failures.last_error = error;
                return SendStep::Failed(DispatchOutcome::TargetFailed);
            }
        };
        let mut response = request.send().await;
        let mut fallback_index = 0_usize;
        while let Err(error) = &response {
            if !error.is_connect() || fallback_index >= attempt.proxy_fallbacks.len() {
                break;
            }
            let fallback = &attempt.proxy_fallbacks[fallback_index];
            fallback_index += 1;
            let fallback_client = match crate::security::egress::provider_client_with_proxy(
                attempt.endpoint.as_str(),
                crate::security::egress::ProviderClientOptions {
                    allow_local: attempt.scope.state.config().allow_private_provider_urls,
                    connect_timeout: attempt.scope.operational_settings.connect_timeout,
                    request_timeout: attempt.scope.operational_settings.request_timeout,
                    streaming: attempt.scope.canonical_stream
                        || attempt.adapter.wants_event_stream(),
                    user_agent: concat!("ExoRoute/", env!("CARGO_PKG_VERSION")).to_owned(),
                    upstream: attempt.scope.operational_settings.upstream,
                },
                Some(fallback),
            )
            .await
            {
                Ok((_, client)) => client,
                Err(proxy_error) => {
                    failures.last_error = format!(
                        "provider '{}' proxy endpoint could not be prepared: {proxy_error}",
                        provider.id
                    );
                    continue;
                }
            };
            let retry_request = match build_upstream_request(
                attempt,
                &fallback_client,
                &attempt.endpoint,
                credential_secret,
                oauth_auth,
                &preparation,
                &attempt.scope.adapter_session_id,
            ) {
                Ok(request) => request,
                Err(build_error) => {
                    failures.last_error = build_error;
                    break;
                }
            };
            response = retry_request.send().await;
        }
        // L-07: the retry decision (and its delay) belongs to the adapter.
        // OpenCode asks for one same-credential retry with a fresh session
        // after a 401/403; every other adapter fails over as before.
        let retry_action = response
            .as_ref()
            .ok()
            .map_or(provider_adapters::RetryAction::Failover, |r| {
                attempt.adapter.on_auth_rejection(r.status())
            });
        if let provider_adapters::RetryAction::RetrySameCredential { delay } = retry_action {
            tracing::debug!(
                provider_id = %provider_id,
                "{delay:?} after auth rejection; retrying once with refreshed session"
            );
            tokio::time::sleep(delay).await;
            let fresh_session_id = uuid::Uuid::new_v4().to_string();
            if let Ok(retry_request) = build_upstream_request(
                attempt,
                &attempt.provider_http,
                &attempt.endpoint,
                credential_secret,
                oauth_auth,
                &preparation,
                &fresh_session_id,
            ) {
                let retried = retry_request.send().await;
                if retried
                    .as_ref()
                    .ok()
                    .is_some_and(|r| r.status().is_success())
                {
                    response = retried;
                }
            }
        }
        response
    };
    if provider_adapters::capabilities(&provider.adapter_id)
        .is_some_and(|capabilities| capabilities.local_quota_tracking)
    {
        attempt
            .scope
            .state
            .gates
            .record_local_quota_attempt(provider_id)
            .await;
    }
    let response_status = response.as_ref().ok().map(|response| response.status());
    attempt
        .adapter
        .finish_upstream_request(
            &attempt.scope.services(),
            preparation,
            provider_adapters::UpstreamAuthContext {
                auth_type: &provider.auth_type,
                auth_header: provider.auth_header.as_deref(),
                secret: credential_secret,
                oauth_auth,
                session_id: &attempt.scope.adapter_session_id,
                protocol: attempt.upstream_protocol,
                model: Some(attempt.target_model),
            },
            response_status,
        )
        .await;
    classify::classify_response(attempt, failures, log, live, credential, response).await
}
