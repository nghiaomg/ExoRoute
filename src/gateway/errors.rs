//! Gateway error responses: JSON error bodies, storage mapping, and
//! rate-limit replies.
//!
//! Keeps response shaping separate from request orchestration so `flow.rs`
//! only decides control flow, never formats error payloads.

use super::*;

pub(in crate::gateway) fn gateway_error(status: StatusCode, message: &str) -> Response {
    (status, Json(json!({"error":{"message":message,"type":if status==StatusCode::UNAUTHORIZED {"authentication_error"} else {"gateway_error"}}}))).into_response()
}

/// Protocol-shaped gateway errors. Anthropic clients (`/v1/messages`) require
/// `{"type":"error","error":{...}}`; returning the OpenAI envelope to them
/// makes a timeout look like an empty/invalid reply ("504 (no body)").
pub(in crate::gateway) fn gateway_error_for(
    protocol: Protocol,
    status: StatusCode,
    message: &str,
) -> Response {
    if protocol == Protocol::Messages {
        return (
            status,
            Json(json!({"type":"error","error":{"type":"api_error","message":message}})),
        )
            .into_response();
    }
    if protocol == Protocol::GoogleGenerateContent {
        return (
            status,
            Json(json!({"error":{"code":status.as_u16(),"message":message,"status":google_error_status(status)}})),
        )
            .into_response();
    }
    gateway_error(status, message)
}

/// Google's status names for the HTTP codes the gateway returns.
fn google_error_status(status: StatusCode) -> &'static str {
    match status {
        StatusCode::BAD_REQUEST | StatusCode::PAYLOAD_TOO_LARGE => "INVALID_ARGUMENT",
        StatusCode::UNAUTHORIZED => "UNAUTHENTICATED",
        StatusCode::FORBIDDEN => "PERMISSION_DENIED",
        StatusCode::NOT_FOUND => "NOT_FOUND",
        StatusCode::TOO_MANY_REQUESTS => "RESOURCE_EXHAUSTED",
        StatusCode::REQUEST_TIMEOUT | StatusCode::GATEWAY_TIMEOUT => "DEADLINE_EXCEEDED",
        StatusCode::SERVICE_UNAVAILABLE => "UNAVAILABLE",
        _ if status.is_server_error() => "INTERNAL",
        _ => "UNKNOWN",
    }
}

pub(in crate::gateway) fn gateway_database_error(error: StorageError) -> Response {
    let status = if error.is_busy() || matches!(&error, StorageError::Full) {
        StatusCode::SERVICE_UNAVAILABLE
    } else {
        StatusCode::INTERNAL_SERVER_ERROR
    };
    tracing::error!(%error, "gateway storage operation failed");
    gateway_error(status, "Gateway storage is unavailable.")
}

pub(in crate::gateway) fn rate_limited_response(
    retry_after: Option<std::time::Duration>,
) -> Response {
    let mut response = gateway_error(StatusCode::TOO_MANY_REQUESTS, "gateway rate limit exceeded");
    if let Some(delay) = retry_after {
        let seconds = delay
            .as_secs()
            .saturating_add(u64::from(delay.subsec_nanos() > 0))
            .max(1);
        if let Ok(value) = HeaderValue::from_str(&seconds.to_string()) {
            response.headers_mut().insert(header::RETRY_AFTER, value);
        }
    }
    response
}

/// `X-RateLimit-Limit` / `X-RateLimit-Remaining` for a gateway response.
/// Headers a client can rely on to pace itself; the limit is the configured
/// per-key token bucket capacity, remaining the post-check balance.
pub(in crate::gateway) fn attach_rate_limit_headers(
    response: Response,
    limit: u32,
    remaining: u32,
) -> Response {
    let mut response = response;
    if let (Ok(limit_value), Ok(remaining_value)) = (
        HeaderValue::from_str(&limit.to_string()),
        HeaderValue::from_str(&remaining.to_string()),
    ) {
        response
            .headers_mut()
            .insert("X-RateLimit-Limit", limit_value);
        response
            .headers_mut()
            .insert("X-RateLimit-Remaining", remaining_value);
    }
    response
}

pub(in crate::gateway) fn attach_request_live_guard(
    mut response: Response,
    live: RequestLiveGuard,
) -> Response {
    response.extensions_mut().insert(live);
    response
}

pub(in crate::gateway) fn track_analytics_response(
    response: Response,
    analytics: RequestAnalytics,
) -> Response {
    let status = response.status();
    let is_event_stream = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("text/event-stream"));
    let stream_outcome = response.extensions().get::<StreamOutcome>().cloned();
    let (parts, body) = response.into_parts();
    let mut completion = analytics.completion_guard();
    let stream = async_stream::stream! {
        let mut chunks = body.into_data_stream();
        while let Some(chunk) = chunks.next().await {
            match chunk {
                Ok(chunk) => yield Ok::<Bytes, axum::Error>(chunk),
                Err(error) => {
                    completion.finish(false);
                    yield Err(error);
                    return;
                }
            }
        }
        let succeeded = if is_event_stream {
            stream_outcome.as_ref().is_some_and(StreamOutcome::completed)
        } else {
            status.is_success()
        };
        completion.finish(succeeded);
    };
    Response::from_parts(parts, Body::from_stream(stream))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn gateway_timeouts_always_carry_a_protocol_shaped_json_body() {
        for protocol in [
            Protocol::Messages,
            Protocol::ChatCompletions,
            Protocol::Responses,
        ] {
            let response = gateway_error_for(
                protocol,
                StatusCode::GATEWAY_TIMEOUT,
                "Upstream request timed out",
            );
            assert_eq!(response.status(), StatusCode::GATEWAY_TIMEOUT);
            assert_eq!(
                response
                    .headers()
                    .get(header::CONTENT_TYPE)
                    .and_then(|value| value.to_str().ok()),
                Some("application/json")
            );
            let body = axum::body::to_bytes(response.into_body(), 4096)
                .await
                .expect("error body");
            let payload: Value = serde_json::from_slice(&body).expect("valid JSON error body");
            if protocol == Protocol::Messages {
                assert_eq!(payload["type"], "error");
                assert_eq!(payload["error"]["type"], "api_error");
            } else {
                assert!(payload["type"].is_null());
                assert_eq!(payload["error"]["type"], "gateway_error");
            }
            assert!(
                payload["error"]["message"]
                    .as_str()
                    .is_some_and(|text| !text.is_empty())
            );
        }
    }
}
