#[cfg(test)]
pub(super) use crate::infra::storage::Field;
#[cfg(test)]
pub(super) use crate::infra::storage::Record;
#[cfg(test)]
pub(super) use crate::infra::storage::Table;
#[cfg(test)]
pub(super) use crate::provider_adapters;
#[cfg(test)]
pub(crate) use crate::security::provider_errors::provider_decode_failure_message;
#[cfg(test)]
pub(super) use crate::state::AppState;
pub(super) use crate::{
    config::{GatewayResourceLimits, OperationalSettings},
    infra::storage::StorageError,
    infra::telemetry::RequestAnalytics,
    protocol::{Protocol, UpstreamProtocol},
    security::api_key_scope::ApiKeyScope,
    security::rate_limit::RateLimitPolicy,
    security::{secure_eq, token_hash},
    state::{RequestLiveGuard, RequestLogRecord},
};
pub(super) use axum::{
    Json,
    body::Body,
    extract::{Extension, Path, State},
    http::{HeaderMap, HeaderValue, Request, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
pub(super) use bytes::Bytes;
pub(super) use futures_util::StreamExt;
pub(super) use serde_json::{Value, json};
pub(super) use std::{sync::Arc, sync::atomic::Ordering, time::Duration};

mod auth;
mod capture;
pub(crate) mod continuity;
mod error_sanitizer;
mod errors;
mod execution;
mod flow;
mod logging;
mod model_alias;
mod quota_rules;
mod request_preparation;
mod retry_policy;
mod routes;
mod streaming;

pub(crate) use crate::security::provider_errors::sanitize_provider_error_body;
use auth::{AuthenticatedClient, authenticate_client};
use error_sanitizer::{provider_http_error_message, read_provider_error_detail};
use execution::handle_request_inner_with_adapter_base_url_override_and_limits;
pub(super) use logging::{GatewayRequestLog, log_request};
use request_preparation::{PreparedGatewayRequest, prepare_gateway_request};
use retry_policy::{can_fail_over_after_provider_rejection, is_retryable, server_retry_deadline};
use streaming::{
    StreamLog, StreamOutcome, StreamTranslationConfig, UpstreamChunkStream, preflight_stream,
    stream_translation_from_chunks,
};

const MAX_PUBLIC_MODEL_RECORDS: usize = 100_000;
// Provider error bodies are diagnostics for the admin request log, not
// pass-through payloads: keep them bounded and redact credential/request fields.
const MAX_PROVIDER_ERROR_BODY_BYTES: usize = 64 * 1024;
const MAX_REQUEST_LOG_ERROR_CHARS: usize = 8 * 1024;

#[derive(Clone)]
pub(crate) struct GatewayRequestContext {
    resource_limits: GatewayResourceLimits,
    operational_settings: OperationalSettings,
    pub(crate) api_key_id: String,
    /// Authorization snapshot taken when the key was authenticated. It travels
    /// with the request so scoped keys stay scoped through continuity work.
    api_key_scope: Arc<ApiKeyScope>,
    analytics: Option<RequestAnalytics>,
}

#[derive(Clone)]
struct GatewayExecutionSettings {
    resource_limits: GatewayResourceLimits,
    operational_settings: OperationalSettings,
    api_key_id: Option<String>,
    api_key_scope: Option<Arc<ApiKeyScope>>,
    analytics: Option<RequestAnalytics>,
    stream_continuity_retry: bool,
}

#[derive(Clone, Copy)]
pub(super) struct RetryableComboExhaustion;

// The handler layer and the request pipeline share the gateway's configuration
// and types, so they are re-exported here as one namespace.
pub(in crate::gateway) use errors::{
    attach_rate_limit_headers, attach_request_live_guard, gateway_database_error, gateway_error,
    gateway_error_for, rate_limited_response, track_analytics_response,
};
pub(in crate::gateway) use flow::*;
pub(crate) use routes::*;

#[cfg(test)]
mod tests;
