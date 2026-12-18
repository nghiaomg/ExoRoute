use super::MAX_PROVIDER_ERROR_BODY_BYTES;
use crate::provider_adapters;
use crate::security::provider_errors::{
    provider_error_client_message, sanitize_provider_error_body,
};
use axum::http::StatusCode;

pub(super) struct ProviderErrorDetail {
    pub(super) log_detail: String,
    pub(super) client_message: String,
}

pub(super) async fn read_provider_error_detail(
    response: reqwest::Response,
    response_limit_bytes: usize,
    status: StatusCode,
) -> ProviderErrorDetail {
    let max_bytes = response_limit_bytes.min(MAX_PROVIDER_ERROR_BODY_BYTES);
    let fallback = format!("HTTP {status}");
    match provider_adapters::read_limited_response(response, max_bytes).await {
        Ok(body) => ProviderErrorDetail {
            client_message: provider_error_client_message(&body, &fallback),
            log_detail: sanitize_provider_error_body(&body),
        },
        Err(error) => ProviderErrorDetail {
            client_message: fallback,
            log_detail: format!("provider error body unavailable: {error}"),
        },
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
