use super::*;

pub(super) const MAX_MODEL_TEST_RESPONSE_BYTES: usize = 256 * 1024;
const MAX_MODEL_TEST_PROVIDER_RESPONSE_CHARS: usize = 8 * 1024;

pub(super) fn model_test_provider_response_body(body: &[u8]) -> Option<String> {
    let detail = crate::security::provider_errors::sanitize_provider_error_body(body);
    if detail.trim().is_empty() {
        return None;
    }
    let mut truncated = detail
        .chars()
        .take(MAX_MODEL_TEST_PROVIDER_RESPONSE_CHARS)
        .collect::<String>();
    if detail.chars().count() > MAX_MODEL_TEST_PROVIDER_RESPONSE_CHARS {
        truncated.push('…');
    }
    Some(truncated)
}

pub(super) fn model_test_non_sse_response(
    provider_status: http::StatusCode,
    content_type: Option<&str>,
    body: &[u8],
) -> super::AdapterModelTestOutcome {
    let content_type = content_type
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| value.chars().take(128).collect::<String>())
        .unwrap_or_else(|| "missing".to_owned());
    super::AdapterModelTestOutcome {
        outcome: TestOutcomeKind::Failed,
        status: Some(http::StatusCode::BAD_GATEWAY.as_u16()),
        message: format!(
            "Provider returned HTTP {} with Content-Type {content_type}; expected text/event-stream",
            provider_status.as_u16()
        ),
        provider_response_body: model_test_provider_response_body(body),
    }
}

pub(crate) fn model_probe_body(model: &str, protocol: Protocol) -> Value {
    match protocol {
        Protocol::ChatCompletions => json!({
            "model": model,
            "messages": [{"role":"user","content":"Reply with OK."}],
            "max_tokens": 1,
            "stream": false,
        }),
        Protocol::GoogleGenerateContent => json!({
            "model": model,
            "contents": [{"role": "user", "parts": [{"text": "Reply with OK."}]}],
            "generationConfig": {"maxOutputTokens": 1},
        }),
        Protocol::Responses => json!({
            "model": model,
            "input": [{
                "role": "user",
                "content": [{"type": "input_text", "text": "Reply with OK."}],
            }],
            "max_output_tokens": 1,
            "stream": false,
        }),
        Protocol::Messages => json!({
            "model": model,
            "messages": [{"role":"user","content":"Reply with OK."}],
            "max_tokens": 1,
            "stream": false,
        }),
    }
}

/// Reads the event stream a forced-streaming probe receives.
///
/// A probe only has to establish that the upstream accepted the request: a
/// refusal — a rejected credential, an unavailable model, a free-tier gate —
/// arrives as an error frame, and a failing HTTP status is already handled by
/// the caller. Scanning the bounded response's frames and rejecting every error
/// frame is therefore enough; this deliberately does not reconstruct a response
/// the way a gateway aggregation for non-streaming clients would.
pub(super) fn model_probe_event_stream(body: &[u8]) -> Result<(), String> {
    let text = std::str::from_utf8(body)
        .map_err(|_| "Provider returned an invalid event stream".to_owned())?;
    let mut frames = 0usize;
    for line in text.lines() {
        let Some(data) = line.strip_prefix("data:") else {
            continue;
        };
        let data = data.trim();
        if data.is_empty() || data == "[DONE]" {
            continue;
        }
        let Ok(frame) = serde_json::from_str::<Value>(data) else {
            continue;
        };
        frames += 1;
        if let Some(message) = provider_event_stream_error(&frame) {
            return Err(message);
        }
    }
    if frames == 0 {
        return Err("Provider event stream ended without a response event".to_owned());
    }
    Ok(())
}

/// Extracts the upstream's own refusal from one event frame.
///
/// The framings differ per upstream protocol — a top-level `error` object on
/// Chat Completions and Responses, an `error` event type, and a failing `status`
/// — so the message is read from whichever shape the frame carries.
pub(super) fn provider_event_stream_error(frame: &Value) -> Option<String> {
    let nested = frame
        .get("error")
        .or_else(|| {
            frame
                .get("response")
                .and_then(|response| response.get("error"))
        })
        .filter(|error| !error.is_null());
    if let Some(error) = nested {
        let message = match error {
            Value::String(message) => Some(message.as_str()),
            Value::Object(object) => object.get("message").and_then(Value::as_str),
            _ => None,
        };
        return Some(
            message
                .map(str::trim)
                .filter(|message| !message.is_empty())
                .unwrap_or("Provider event stream reported an error")
                .to_owned(),
        );
    }
    let failed = matches!(
        frame.get("type").and_then(Value::as_str),
        Some("error" | "response.failed")
    ) || frame.get("status").and_then(Value::as_str) == Some("failed")
        || frame
            .get("response")
            .and_then(|response| response.get("status"))
            .and_then(Value::as_str)
            == Some("failed");
    failed.then(|| {
        frame
            .get("message")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|message| !message.is_empty())
            .unwrap_or("Provider event stream reported a failed response")
            .to_owned()
    })
}

pub(super) async fn test_api_key_credential_impl<A: ProviderAdapter + ?Sized>(
    adapter: &A,
    options: AdapterApiKeyRequest<'_>,
) -> AdapterKeyTestOutcome {
    let failed = |status, message: String| AdapterKeyTestOutcome {
        outcome: TestOutcomeKind::Failed,
        status,
        message,
    };
    let endpoint = match adapter.model_list_endpoint(options.base_url) {
        Ok(endpoint) => endpoint,
        Err(error) => return failed(None, error),
    };
    let (endpoint, client) = match egress::provider_client(
        endpoint.as_str(),
        options.services.config.allow_private_provider_urls,
        options
            .services
            .config
            .connect_timeout
            .min(std::time::Duration::from_secs(3)),
        options
            .services
            .config
            .request_timeout
            .min(std::time::Duration::from_secs(10)),
        false,
        concat!("ExoRoute/", env!("CARGO_PKG_VERSION")),
        options.services.operational_settings().settings.upstream,
    )
    .await
    {
        Ok(result) => result,
        Err(error) => return failed(None, format!("Provider egress check failed: {error}")),
    };
    let request = match crate::provider_adapters::apply_custom_headers(
        client.get(endpoint),
        options.custom_headers,
    ) {
        Ok(request) => request,
        Err(error) => return failed(None, error),
    };
    let request = if options.preferred_protocol == "messages" {
        request.header("anthropic-version", "2023-06-01")
    } else {
        request
    };
    let request = match adapter.apply_request_auth(
        request,
        options.auth_type,
        options.auth_header,
        Some(options.credential),
        None,
        "credential-test",
    ) {
        Ok(request) => request,
        Err(error) => return failed(None, error),
    };
    match request.send().await {
        Ok(response) if response.status().is_success() => AdapterKeyTestOutcome {
            outcome: TestOutcomeKind::Passed,
            status: Some(response.status().as_u16()),
            message: "API key test passed".to_owned(),
        },
        Ok(response) => failed(
            Some(response.status().as_u16()),
            format!(
                "Provider returned HTTP {} while testing this key",
                response.status().as_u16()
            ),
        ),
        Err(error) => failed(
            None,
            format!("Could not reach provider: {}", error.without_url()),
        ),
    }
}

/// Builds the probe's pinned client for one proxy endpoint of the provider's
/// bound proxy. Index `proxy_index` past the end of the bound endpoints (or
/// any index when the provider has no proxy) builds the direct pinned client.
async fn probe_client(
    request: &AdapterModelTestRequest<'_>,
    endpoint: &reqwest::Url,
    proxy_index: usize,
) -> Result<(reqwest::Url, reqwest::Client), String> {
    let upstream = request.services.operational_settings().settings.upstream;
    let connect_timeout = request
        .services
        .config
        .connect_timeout
        .min(std::time::Duration::from_secs(3));
    let request_timeout = request
        .services
        .config
        .request_timeout
        .min(std::time::Duration::from_secs(10));
    let user_agent = concat!("ExoRoute/", env!("CARGO_PKG_VERSION"));
    match request.proxy_endpoints.get(proxy_index) {
        Some(proxy) => {
            egress::provider_client_with_proxy(
                endpoint.as_str(),
                egress::ProviderClientOptions {
                    allow_local: request.services.config.allow_private_provider_urls,
                    connect_timeout,
                    request_timeout,
                    streaming: false,
                    user_agent: user_agent.to_owned(),
                    upstream,
                },
                Some(proxy),
            )
            .await
        }
        None => {
            egress::provider_client(
                endpoint.as_str(),
                request.services.config.allow_private_provider_urls,
                connect_timeout,
                request_timeout,
                false,
                user_agent,
                upstream,
            )
            .await
        }
    }
}

pub(super) async fn test_api_key_model_impl<A: ProviderAdapter + ?Sized>(
    adapter: &A,
    request: AdapterModelTestRequest<'_>,
) -> AdapterModelTestOutcome {
    let failed = |status, message: String| AdapterModelTestOutcome {
        outcome: TestOutcomeKind::Failed,
        status,
        message,
        provider_response_body: None,
    };
    let endpoint = match adapter.endpoint(request.base_url, request.protocol, None) {
        Ok(endpoint) => endpoint,
        Err(error) => return failed(None, error),
    };
    let mut last_rejection = None;
    // An upstream that refuses a non-streaming inference would answer this probe
    // with its refusal instead of the credential's real verdict.
    let expects_event_stream = adapter.probe_requires_event_stream();
    for (index, credential) in request.credentials.iter().enumerate() {
        let request_id = uuid::Uuid::new_v4().to_string();
        let mut body = model_probe_body(request.model, request.protocol);
        if expects_event_stream {
            body["stream"] = json!(true);
        }
        adapter.prepare_body(&mut body, &request_id);
        let secret = credential.as_deref();
        if secret.is_none() && request.auth_type != "none" {
            continue;
        }
        let preparation = match prepare_upstream_request(
            adapter.adapter_id(),
            AdapterRequestContext {
                services: request.services,
                base_url: request.base_url,
                model: request.model,
                request_id: &request_id,
                auth: UpstreamAuthContext {
                    auth_type: request.auth_type,
                    auth_header: request.auth_header,
                    secret,
                    oauth_auth: None,
                    session_id: &request_id,
                    protocol: request.protocol.into(),
                    model: Some(request.model),
                },
            },
            &mut body,
        )
        .await
        {
            Ok(preparation) => preparation,
            Err(error)
                if request.credentials.len() > 1
                    && index + 1 < request.credentials.len()
                    && matches!(
                        error.status,
                        Some(
                            http::StatusCode::UNAUTHORIZED
                                | http::StatusCode::FORBIDDEN
                                | http::StatusCode::TOO_MANY_REQUESTS
                        )
                    ) =>
            {
                last_rejection = error.status.map(|status| (status.as_u16(), None));
                continue;
            }
            Err(error) => {
                return AdapterModelTestOutcome {
                    outcome: TestOutcomeKind::Failed,
                    status: error.status.map(|status| status.as_u16()),
                    message: error.message,
                    provider_response_body: error.provider_response_body,
                };
            }
        };
        // A probe through a bound proxy retries only connect-class failures:
        // those are the only errors where the upstream provably never received
        // the probe, so the credential state the send path writes stays true
        // to what the upstream actually saw.
        let mut proxy_index = 0usize;
        let response = loop {
            let (send_endpoint, client) = match probe_client(&request, &endpoint, proxy_index).await
            {
                Ok(result) => result,
                Err(error) => {
                    return failed(None, format!("Provider egress check failed: {error}"));
                }
            };
            let mut provider_request = client
                .post(send_endpoint)
                .json(&body)
                .header("x-request-id", &request_id);
            provider_request = match crate::provider_adapters::apply_custom_headers(
                provider_request,
                request.custom_headers,
            ) {
                Ok(request) => request,
                Err(error) => return failed(None, error),
            };
            if request.protocol == Protocol::Messages {
                provider_request = provider_request.header("anthropic-version", "2023-06-01");
            }
            if expects_event_stream {
                provider_request =
                    provider_request.header(http::header::ACCEPT, "text/event-stream");
            }
            let empty_client_headers = HeaderMap::new();
            provider_request =
                adapter.apply_client_headers(provider_request, &empty_client_headers);
            for (name, value) in &preparation.headers {
                provider_request = provider_request.header(name, value);
            }
            provider_request = match adapter.apply_upstream_request_auth(
                provider_request,
                UpstreamAuthContext {
                    auth_type: request.auth_type,
                    auth_header: request.auth_header,
                    secret,
                    oauth_auth: None,
                    session_id: &request_id,
                    protocol: request.protocol.into(),
                    model: Some(request.model),
                },
            ) {
                Ok(request) => request,
                Err(error) => return failed(None, error),
            };
            if capabilities(adapter.adapter_id())
                .is_some_and(|capabilities| capabilities.local_quota_tracking)
            {
                request
                    .services
                    .record_local_quota_attempt(request.provider_id)
                    .await;
            }
            match provider_request.send().await {
                Ok(response) => break response,
                Err(error) => {
                    let has_fallback = proxy_index + 1 < request.proxy_endpoints.len();
                    if !error.is_connect() || !has_fallback {
                        return failed(
                            None,
                            format!("Could not reach provider: {}", error.without_url()),
                        );
                    }
                    proxy_index += 1;
                }
            }
        };
        let response_status = Some(response.status());
        adapter
            .finish_upstream_request(
                request.services,
                preparation,
                UpstreamAuthContext {
                    auth_type: request.auth_type,
                    auth_header: request.auth_header,
                    secret,
                    oauth_auth: None,
                    session_id: &request_id,
                    protocol: request.protocol.into(),
                    model: Some(request.model),
                },
                response_status,
            )
            .await;
        if request.credentials.len() > 1
            && index + 1 < request.credentials.len()
            && adapter.retry_upstream_response_as_key_rejection()
            && matches!(
                response.status(),
                http::StatusCode::UNAUTHORIZED
                    | http::StatusCode::FORBIDDEN
                    | http::StatusCode::TOO_MANY_REQUESTS
            )
        {
            let status = response.status().as_u16();
            let outcome = model_probe_response(
                adapter,
                response,
                expects_event_stream,
                request.protocol,
                request.model,
            )
            .await;
            last_rejection = Some((status, outcome.provider_response_body));
        } else {
            return model_probe_response(
                adapter,
                response,
                expects_event_stream,
                request.protocol,
                request.model,
            )
            .await;
        }
    }
    if let Some((status, provider_response_body)) = last_rejection {
        AdapterModelTestOutcome {
            outcome: TestOutcomeKind::Failed,
            status: Some(status),
            message: format!("Provider rejected all enabled API keys (HTTP {status})"),
            provider_response_body,
        }
    } else {
        failed(
            Some(http::StatusCode::SERVICE_UNAVAILABLE.as_u16()),
            format!(
                "Provider '{}' has no usable API key for this model test",
                request.provider_id
            ),
        )
    }
}

async fn model_probe_response<A: ProviderAdapter + ?Sized>(
    adapter: &A,
    response: reqwest::Response,
    expects_event_stream: bool,
    protocol: Protocol,
    model: &str,
) -> AdapterModelTestOutcome {
    let status = response.status();
    if !status.is_success() {
        let provider_response_body =
            match read_limited_response(response, MAX_MODEL_TEST_RESPONSE_BYTES).await {
                Ok(body) => model_test_provider_response_body(&body),
                Err(_) => None,
            };
        return AdapterModelTestOutcome {
            outcome: TestOutcomeKind::Failed,
            status: Some(status.as_u16()),
            message: format!("Provider returned HTTP {}", status.as_u16()),
            provider_response_body,
        };
    }
    let body = match read_limited_response(response, MAX_MODEL_TEST_RESPONSE_BYTES).await {
        Ok(body) => body,
        Err(error) => {
            return AdapterModelTestOutcome {
                outcome: TestOutcomeKind::Failed,
                status: Some(http::StatusCode::BAD_GATEWAY.as_u16()),
                message: format!("Provider test response could not be read: {error}"),
                provider_response_body: None,
            };
        }
    };
    let provider_response_body = model_test_provider_response_body(&body);
    let value = match serde_json::from_slice::<Value>(&body) {
        Ok(value) => value,
        Err(_) if expects_event_stream => {
            return match model_probe_event_stream(&body) {
                Ok(()) => AdapterModelTestOutcome {
                    outcome: TestOutcomeKind::Passed,
                    status: Some(status.as_u16()),
                    message: "Model responded successfully".to_owned(),
                    provider_response_body: None,
                },
                Err(message) => AdapterModelTestOutcome {
                    outcome: TestOutcomeKind::Failed,
                    status: Some(http::StatusCode::BAD_GATEWAY.as_u16()),
                    message,
                    provider_response_body,
                },
            };
        }
        Err(_) => {
            return AdapterModelTestOutcome {
                outcome: TestOutcomeKind::Failed,
                status: Some(http::StatusCode::BAD_GATEWAY.as_u16()),
                message: "Provider returned a non-JSON inference response".to_owned(),
                provider_response_body: provider_response_body.clone(),
            };
        }
    };
    let normalized = match adapter.normalize_response(value) {
        Ok(normalized) => normalized,
        Err(error) => {
            return AdapterModelTestOutcome {
                outcome: TestOutcomeKind::Failed,
                status: Some(http::StatusCode::BAD_GATEWAY.as_u16()),
                message: error,
                provider_response_body,
            };
        }
    };
    if let Err(error) =
        crate::protocol::decode_upstream_response(protocol.into(), &normalized, model)
    {
        return AdapterModelTestOutcome {
            outcome: TestOutcomeKind::Failed,
            status: Some(http::StatusCode::BAD_GATEWAY.as_u16()),
            message: error,
            provider_response_body,
        };
    }
    AdapterModelTestOutcome {
        outcome: TestOutcomeKind::Passed,
        status: Some(status.as_u16()),
        message: "Model responded successfully".to_owned(),
        provider_response_body: None,
    }
}

/// One OAuth model probe through the shared pipeline (O-11).
///
/// The six per-adapter probe copies differed only in how they resolved the
/// credential into an [`OAuthRequestAuth`], which protocol and body extras
/// the probe sends, whether private provider URLs are allowed, and which
/// user agent identifies the client. Everything else — egress client
/// construction with the standard timeout caps, request assembly through
/// the adapter's own hooks, bounded body read, and outcome classification —
/// is this one pipeline.
#[allow(clippy::too_many_arguments)]
pub(super) async fn test_oauth_model_pipeline<A: OAuthModelProbe + ?Sized>(
    adapter: &A,
    state: &AdapterServices,
    base_url: &str,
    model: &str,
    protocol: Protocol,
    allow_private_urls: bool,
    user_agent: &str,
    auth: OAuthRequestAuth,
    auth_type: &str,
    body_mutator: impl FnOnce(&mut Value),
    response_kind: OAuthProbeResponse,
) -> AdapterModelTestOutcome {
    let failed = |status, message: String| AdapterModelTestOutcome {
        outcome: TestOutcomeKind::Failed,
        status,
        message,
        provider_response_body: None,
    };
    let endpoint = match adapter.endpoint(base_url, protocol, None) {
        Ok(endpoint) => endpoint,
        Err(error) => return failed(None, error),
    };
    let (endpoint, client) = match egress::provider_client(
        endpoint.as_str(),
        allow_private_urls,
        state
            .config
            .connect_timeout
            .min(std::time::Duration::from_secs(3)),
        state
            .config
            .request_timeout
            .min(std::time::Duration::from_secs(10)),
        false,
        user_agent,
        state.operational_settings().settings.upstream,
    )
    .await
    {
        Ok(result) => result,
        Err(error) => return failed(None, format!("provider egress check failed: {error}")),
    };
    let request_id = uuid::Uuid::new_v4().to_string();
    let mut body = model_probe_body(model, protocol);
    body_mutator(&mut body);
    adapter.prepare_body(&mut body, &request_id);
    let accept = match response_kind {
        OAuthProbeResponse::Json => "application/json",
        OAuthProbeResponse::EventStream => "text/event-stream",
    };
    let request = client
        .post(endpoint)
        .header("Accept", accept)
        .header("x-request-id", &request_id)
        .json(&body);
    let request = adapter.apply_client_headers(request, &HeaderMap::new());
    let request = match adapter.apply_request_auth(
        request,
        auth_type,
        None,
        None,
        Some(&auth),
        &request_id,
    ) {
        Ok(request) => request,
        Err(error) => return failed(None, error),
    };
    let response = match request.send().await {
        Ok(response) => response,
        Err(error) => {
            return failed(
                None,
                format!("Could not reach provider: {}", error.without_url()),
            );
        }
    };
    let status = response.status();
    if !status.is_success() {
        let provider_response_body =
            match read_limited_response(response, MAX_MODEL_TEST_RESPONSE_BYTES).await {
                Ok(bytes) => model_test_provider_response_body(&bytes),
                Err(_) => None,
            };
        return AdapterModelTestOutcome {
            outcome: TestOutcomeKind::Failed,
            status: Some(status.as_u16()),
            message: format!("Provider returned HTTP {}", status.as_u16()),
            provider_response_body,
        };
    }
    match response_kind {
        OAuthProbeResponse::Json => {
            let bytes = match read_limited_response(response, MAX_MODEL_TEST_RESPONSE_BYTES).await {
                Ok(bytes) => bytes,
                Err(error) => {
                    return failed(
                        Some(http::StatusCode::BAD_GATEWAY.as_u16()),
                        format!("Provider test response could not be read: {error}"),
                    );
                }
            };
            let value = match serde_json::from_slice::<Value>(&bytes) {
                Ok(value) => value,
                Err(_) => {
                    return failed(
                        Some(http::StatusCode::BAD_GATEWAY.as_u16()),
                        "Provider returned a non-JSON inference response".to_owned(),
                    );
                }
            };
            if let Err(error) = adapter.normalize_response(value) {
                return failed(Some(http::StatusCode::BAD_GATEWAY.as_u16()), error);
            }
            AdapterModelTestOutcome {
                outcome: TestOutcomeKind::Passed,
                status: Some(status.as_u16()),
                message: "Model responded successfully".to_owned(),
                provider_response_body: None,
            }
        }
        OAuthProbeResponse::EventStream => {
            // Codex answers with SSE framing but no Content-Type behind some
            // transports; the probe accepts that framing (the adapter opted
            // in via allows_missing_event_stream_content_type) and decodes
            // the bounded body itself.
            if !super::sse::accepts_event_stream_response(
                &response,
                adapter.allows_missing_event_stream_content_type(),
            ) {
                let content_type = response
                    .headers()
                    .get(http::header::CONTENT_TYPE)
                    .and_then(|value| value.to_str().ok())
                    .map(str::to_owned);
                let bytes =
                    match read_limited_response(response, MAX_MODEL_TEST_RESPONSE_BYTES).await {
                        Ok(bytes) => bytes,
                        Err(error) => {
                            let mut outcome =
                                model_test_non_sse_response(status, content_type.as_deref(), &[]);
                            outcome.message.push_str(&format!(
                                "; provider response body could not be read: {error}"
                            ));
                            return outcome;
                        }
                    };
                return model_test_non_sse_response(status, content_type.as_deref(), &bytes);
            }
            let missing_content_type = response.headers().get(http::header::CONTENT_TYPE).is_none();
            if missing_content_type {
                let bytes =
                    match read_limited_response(response, MAX_MODEL_TEST_RESPONSE_BYTES).await {
                        Ok(bytes) => bytes,
                        Err(error) => {
                            return failed(Some(http::StatusCode::BAD_GATEWAY.as_u16()), error);
                        }
                    };
                match parse_adapter_event_stream(&bytes) {
                    Ok(_) => AdapterModelTestOutcome {
                        outcome: TestOutcomeKind::Passed,
                        status: Some(status.as_u16()),
                        message: "Model responded successfully".to_owned(),
                        provider_response_body: None,
                    },
                    Err(error) => AdapterModelTestOutcome {
                        outcome: TestOutcomeKind::Failed,
                        status: Some(http::StatusCode::BAD_GATEWAY.as_u16()),
                        message: error.message,
                        provider_response_body: model_test_provider_response_body(&bytes),
                    },
                }
            } else {
                match adapter
                    .read_event_stream(response, MAX_MODEL_TEST_RESPONSE_BYTES)
                    .await
                {
                    Ok(_) => AdapterModelTestOutcome {
                        outcome: TestOutcomeKind::Passed,
                        status: Some(status.as_u16()),
                        message: "Model responded successfully".to_owned(),
                        provider_response_body: None,
                    },
                    Err(error) => AdapterModelTestOutcome {
                        outcome: TestOutcomeKind::Failed,
                        status: Some(http::StatusCode::BAD_GATEWAY.as_u16()),
                        message: error.message.clone(),
                        provider_response_body: None,
                    },
                }
            }
        }
    }
}

/// How an OAuth probe reads a successful response: a JSON body the adapter
/// normalises, or an event stream the adapter decodes (Codex).
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum OAuthProbeResponse {
    Json,
    EventStream,
}
