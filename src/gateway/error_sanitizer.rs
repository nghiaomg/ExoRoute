use super::MAX_PROVIDER_ERROR_BODY_BYTES;
use crate::provider_adapters;
use crate::security::provider_errors::sanitize_provider_error_body;
use axum::http::StatusCode;
use serde_json::Value;

pub(super) async fn read_provider_error_detail(
    response: reqwest::Response,
    response_limit_bytes: usize,
) -> String {
    let max_bytes = response_limit_bytes.min(MAX_PROVIDER_ERROR_BODY_BYTES);
    match provider_adapters::read_limited_response(response, max_bytes).await {
        Ok(body) => sanitize_provider_error_body(&body),
        Err(error) => format!("provider error body unavailable: {error}"),
    }
}

pub(super) fn provider_http_error_message(
    provider_id: &str,
    status: StatusCode,
    detail: &str,
) -> String {
    let detail = detail.trim();
    if detail.is_empty() {
        format!("provider '{provider_id}' returned HTTP {}", status.as_u16())
    } else {
        format!(
            "provider '{provider_id}' returned HTTP {}: {detail}",
            status.as_u16()
        )
    }
}
