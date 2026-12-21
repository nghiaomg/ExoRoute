use super::*;
use provider::{ProviderCredential, ProviderUpstreamResult};
use send::SendStep;
use target_preparation::AttemptContext;

/// Classifies the upstream response into a completed result or a rotate
/// step, mirroring the original pipeline's response match arm by arm.
pub(super) async fn classify_response(
    attempt: &mut AttemptContext<'_>,
    failures: &mut TargetLoopFailures,
    log: &RequestLogPayload<'_>,
    live: &RequestLiveGuard,
    credential: &ProviderCredential,
    response: Result<reqwest::Response, reqwest::Error>,
) -> SendStep {
    let provider_id = &attempt.provider.id;
    match response {
        Ok(response)
            if credential.id.is_some()
                && attempt.adapter.retry_upstream_response_as_key_rejection()
                && attempt.adapter.is_key_rejection_status(response.status()) =>
        {
            let status = response.status();
            failures.last_key_rejection = Some(status);
            if attempt.adapter.is_quota_rejection(status) {
                failures.upstream_retry_after = response
                    .headers()
                    .get(header::RETRY_AFTER)
                    .filter(|value| value.as_bytes().len() <= 128)
                    .cloned();
                record_quota_rejection(attempt, failures, credential).await;
            }
            let provider_error = read_provider_error_detail(
                response,
                attempt
                    .scope
                    .operational_settings
                    .upstream_response_limit_bytes,
                status,
            )
            .await;
            let logged_error =
                provider_http_error_message(provider_id, status, &provider_error.log_detail);
            let should_mark_invalid = attempt
                .adapter
                .should_mark_api_key_invalid(status, &provider_error.log_detail);
            if should_mark_invalid
                && let Some(key_id) = credential.id.as_deref()
                // An adapter may be able to replace the rejected secret in
                // place — Muse mints a fresh inference key from the durable
                // device token stored beside it — and a repaired credential
                // must stay in rotation instead of being marked invalid.
                && !attempt
                    .adapter
                    .repair_rejected_credential(&attempt.scope.services(), provider_id, key_id, status)
                    .await
                && let Err(storage_error) =
                    mark_provider_key_invalid(&attempt.scope.state, provider_id, key_id, Some(status)).await
            {
                tracing::error!(
                    %storage_error,
                    provider_id = %provider_id,
                    "failed to mark a rejected provider API key invalid"
                );
                return SendStep::Failed(DispatchOutcome::Storage(storage_error));
            }
            log_request(
                &attempt.scope.state,
                Some(live),
                log.provider_failure(
                    provider_id,
                    attempt.upstream_protocol,
                    credential.id.as_deref(),
                    status,
                    &logged_error,
                    attempt.target_model,
                ),
            );
            SendStep::Rotate
        }
        Ok(response)
            if attempt.adapter.wants_event_stream()
                && !attempt.scope.canonical_stream
                && response.status().is_success() =>
        {
            failures.selected_credential_id = credential.id.clone();
            mark_provider_key_used(&attempt.scope.state, credential).await;
            if provider_adapters::accepts_event_stream_response(
                &response,
                attempt.adapter.allows_missing_event_stream_content_type(),
            ) {
                match attempt
                    .adapter
                    .read_event_stream(
                        response,
                        attempt
                            .scope
                            .operational_settings
                            .upstream_response_limit_bytes,
                    )
                    .await
                {
                    Ok(value) => {
                        SendStep::Completed(ProviderUpstreamResult::AdapterResponse { value })
                    }
                    Err(error)
                        if provider_adapters::adapter_sse_error_can_fail_over(false, &error) =>
                    {
                        failures.last_adapter_sse_failure = Some(error);
                        SendStep::Rotate
                    }
                    Err(error) => {
                        SendStep::Completed(ProviderUpstreamResult::AdapterSseFailure { error })
                    }
                }
            } else {
                SendStep::Completed(ProviderUpstreamResult::Response(response))
            }
        }
        Ok(response) if attempt.scope.canonical_stream && response.status().is_success() => {
            failures.selected_credential_id = credential.id.clone();
            mark_provider_key_used(&attempt.scope.state, credential).await;
            if !provider_adapters::accepts_event_stream_response(
                &response,
                attempt.adapter.allows_missing_event_stream_content_type(),
            ) {
                SendStep::Completed(ProviderUpstreamResult::Response(response))
            } else {
                match preflight_stream(
                    response,
                    attempt.upstream_protocol,
                    attempt.scope.client_protocol,
                    attempt.target_model,
                    attempt.scope.operational_settings.stream_idle_timeout,
                    attempt.scope.resource_limits,
                )
                .await
                {
                    Ok(chunks) => SendStep::Completed(ProviderUpstreamResult::Stream { chunks }),
                    Err(error) => {
                        failures.last_status = StatusCode::BAD_GATEWAY;
                        failures.last_error = format!(
                            "provider '{provider_id}' stream failed before output: {error}"
                        );
                        failures.last_adapter_sse_failure = Some(AdapterSseError::new(error, true));
                        SendStep::Rotate
                    }
                }
            }
        }
        Ok(response) => {
            mark_provider_key_used(&attempt.scope.state, credential).await;
            failures.selected_credential_id = credential.id.clone();
            if response.status().is_success() {
                attempt
                    .adapter
                    .on_success_clear_breaker(
                        &attempt.scope.services(),
                        &attempt.provider.id,
                        credential.id.as_deref(),
                        attempt.target_model,
                    )
                    .await;
            }
            if response.status().is_success() {
                let latency_ms =
                    u64::try_from(log.started.elapsed().as_millis()).unwrap_or(u64::MAX);
                attempt.scope.state.record_routing_latency(
                    &crate::gateway::model_alias::routing_key(
                        &attempt.provider.id,
                        attempt.target_model,
                    ),
                    latency_ms,
                );
                SendStep::Completed(ProviderUpstreamResult::Response(response))
            } else {
                let status = response.status();
                SendStep::Failed(
                    outcome::unsuccessful_status(attempt, failures, log, live, response, status)
                        .await,
                )
            }
        }
        Err(error) => {
            failures.selected_credential_id = credential.id.clone();
            SendStep::Failed(outcome::transport_failure(attempt, failures, log, live, error).await)
        }
    }
}

/// Records an Antigravity quota cooldown when the rejection was quota-typed.
async fn record_quota_rejection(
    attempt: &AttemptContext<'_>,
    failures: &mut TargetLoopFailures,
    credential: &ProviderCredential,
) {
    attempt
        .adapter
        .on_quota_rejection(
            &attempt.scope.services(),
            &attempt.provider.id,
            credential.id.as_deref(),
            attempt.target_model,
            failures.upstream_retry_after.as_ref(),
        )
        .await;
}
