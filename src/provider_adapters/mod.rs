//! Provider boundary for upstream authentication, discovery, translation,
//! usage, and probing.
//!
//! One directory module per upstream provider implements
//! [`ProviderAdapter`], the small gateway-facing facade defined in
//! [`traits`]. Behaviour only some adapters have — discovery, probing,
//! event-stream decoding, OAuth sign-in, usage, credential policy — lives
//! in the narrow capability traits there, each defaulting to an honest
//! unsupported answer. Shared pipelines (generic discovery, generic
//! probing, OAuth storage, the SSE primitives) live at this level and must
//! not be copied into a provider directory.
//!
//! This module only declares submodules and re-exports; the registry
//! tables live in [`registry`].

pub(crate) mod auth;
mod discovery;
mod dispatch;
mod images;
pub(crate) mod keys;
pub(crate) mod kiro;
mod model_test;
mod oauth_store;
mod presets;
mod registry;
mod runtime;
mod services;
mod sse;
#[cfg(test)]
mod tests;
pub(crate) mod traits;
mod usage;
mod workspace_relay;

mod antigravity;
mod azure;
mod cline;
mod cloud_api;
mod codex;
mod command_code;
mod compat;
mod devin_cli;
mod devin_desktop;
mod freebuff;
mod generic;
mod ids;
mod kilo;
mod kilocode;
mod muse;
mod nvidia_nim;
mod opencode;
mod openrouter;
mod qoder;
mod vertex;

#[cfg(test)]
use crate::state::AppState;
use crate::{
    protocol::{Protocol, UpstreamProtocol},
    security::egress,
};
use http::{HeaderMap, HeaderValue, StatusCode};
use serde::Deserialize;
use serde_json::{Value, json};
#[cfg(test)]
use std::collections::BTreeMap;

#[cfg(test)]
use crate::provider_adapters::auth::codex::{self as codex_oauth, CodexAccount};
#[cfg(test)]
pub(super) use codex::{
    CodexAccountMatchState, build_codex_model_request, parse_codex_model_list, save_codex_account,
};
#[cfg(test)]
use command_code::{
    fetch_command_code_usage, normalize_command_code_reasoning_effort, parse_command_code_usage,
    parse_rfc3339_epoch, test_command_code_api_key,
};
pub use ids::*;
pub(crate) use openrouter::routing::OpenRouterProviderRouting;
#[cfg(test)]
use presets::all_presets;
pub(crate) use registry::local_transport_client;
pub use registry::{
    AdapterApiKeyRequest, AdapterCapabilities, AdapterDeviceAuthorization, AdapterDevicePoll,
    AdapterKeyTestOutcome, AdapterModelTestOutcome, AdapterModelTestRequest, AdapterOAuthAccount,
    AdapterRequestContext, ApiKeyAuthCallback, ModelDiscoveryResult, OAuthRequestAuth,
    ProviderCategory, ProviderLabel, ProviderModelPage, ProviderPreset, UpstreamAuthContext,
};
pub use registry::{send_local_upstream_request, uses_local_transport};
pub use services::AdapterServices;
pub use traits::*;

pub(crate) use discovery::{
    GenericModelDiscoveryRequest, discover_generic_api_key_models,
    discover_generic_api_key_models_with_timeout, provider_models_url,
};
pub(crate) use discovery::{discover_api_key_models, parse_provider_model_page};

#[cfg(test)]
pub use presets::presets;
pub use presets::{
    ProviderPresetCatalog, capabilities, preset_for_adapter, supported_upstream_protocols,
};

pub use usage::{
    ProviderUsageCreditBalance, ProviderUsageQuota, ProviderUsageResetPeriod, ProviderUsageSnapshot,
};

#[cfg(test)]
pub use dispatch::retry_upstream_response_as_key_rejection;
pub use dispatch::{
    apply_custom_headers, prepare_provider_images, prepare_request_body, prepare_upstream_request,
};
#[cfg(test)]
pub use runtime::auth_panel_is_known;
#[cfg(test)]
pub use runtime::known_auth_panels;
pub use runtime::{
    default_auth_type, is_oauth_only_adapter, legacy_adapter_id, model_upstream_protocol,
    supports_upstream_protocol, validate_adapter_config,
};
pub use workspace_relay::{AdapterWorkspaceChatOutcome, AdapterWorkspaceChatRequest};

pub(crate) use model_test::model_probe_body;
#[cfg(test)]
use model_test::model_test_non_sse_response;
use model_test::{
    MAX_MODEL_TEST_RESPONSE_BYTES, model_test_provider_response_body, test_api_key_credential_impl,
    test_api_key_model_impl,
};
#[cfg(test)]
use model_test::{model_probe_event_stream, provider_event_stream_error};

pub(crate) use sse::{
    AdapterSseError, ResponsesStreamAccumulator, accepts_event_stream_response,
    adapter_sse_error_can_fail_over, parse_adapter_event_stream, read_codex_event_stream,
    read_limited_response, upstream_transport_error_message,
};
pub(crate) use workspace_relay::{
    MAX_WORKSPACE_CHAT_RESPONSE_BYTES, relay_workspace_inference_impl,
    relay_workspace_inference_stream_impl,
};

pub(super) const MAX_API_MODEL_PAGE_BYTES: usize = 4 * 1024 * 1024;
pub(super) const MAX_API_MODELS: usize = 10_000;

/// Adapter-specific work that must happen after request conversion but before
/// the upstream request body is serialized. The gateway owns the lifecycle
/// and applies the returned headers after caller headers so an adapter can
/// protect its per-request routing context.
#[derive(Default)]
pub struct AdapterRequestPreparation {
    pub(crate) headers: HeaderMap,
    pub(crate) finish_endpoint: Option<reqwest::Url>,
    pub(crate) finish_run_id: Option<String>,
}

impl AdapterRequestPreparation {
    pub(crate) fn new(
        headers: HeaderMap,
        finish_endpoint: Option<reqwest::Url>,
        finish_run_id: Option<String>,
    ) -> Self {
        Self {
            headers,
            finish_endpoint,
            finish_run_id,
        }
    }
}

#[derive(Debug)]
pub struct AdapterRequestError {
    pub(crate) status: Option<StatusCode>,
    pub(crate) retry_after: Option<HeaderValue>,
    pub(crate) message: String,
    pub(crate) provider_response_body: Option<String>,
}

impl AdapterRequestError {
    pub(crate) fn new(
        status: Option<StatusCode>,
        retry_after: Option<HeaderValue>,
        message: impl Into<String>,
    ) -> Self {
        Self {
            status,
            retry_after,
            message: message.into(),
            provider_response_body: None,
        }
    }

    pub(crate) fn with_provider_response_body(mut self, body: Option<String>) -> Self {
        self.provider_response_body = body;
        self
    }
}

/// Looks up one registered adapter by id. Returns the `&'static` trait
/// object directly — no per-method free-function wrappers (S-06); callers
/// hold the adapter and call the method they need.
pub fn adapter(adapter_id: &str) -> Option<&'static dyn ProviderAdapter> {
    registry::adapter(adapter_id)
}

/// Every registered adapter, in registration order.
pub fn adapters() -> &'static [&'static dyn ProviderAdapter] {
    registry::adapters()
}

/// Looks up one registered adapter by id as the narrow gateway-attempt
/// view. The registry is the one place that widens a concrete adapter to
/// the facade; callers that only run an attempt widen once, here, to the
/// exact capability surface they use.
pub fn gateway_attempt_adapter(adapter_id: &str) -> Option<&'static dyn GatewayAttemptAdapter> {
    registry::gateway_attempt_adapter(adapter_id)
}

/// Relays one prepared workspace chat request to a provider. This transport
/// never writes credential state: unlike the model probes it only reads
/// the stored configuration and sends the caller's prepared body.
pub async fn relay_workspace_inference(
    adapter_id: &str,
    request: AdapterWorkspaceChatRequest<'_>,
) -> Result<AdapterWorkspaceChatOutcome, AdapterRequestError> {
    let Some(adapter) = adapter(adapter_id) else {
        return Err(AdapterRequestError::new(
            None,
            None,
            "provider adapter is not registered",
        ));
    };
    relay_workspace_inference_impl(adapter, request).await
}

/// Relays one prepared workspace chat request as a live streaming response.
/// Exactly one upstream attempt is made — a stream that already reached the
/// provider must never be retried — and nothing is persisted. The caller
/// owns idle/overall deadlines and reads the body incrementally.
pub async fn relay_workspace_inference_stream(
    adapter_id: &str,
    request: AdapterWorkspaceChatRequest<'_>,
) -> Result<reqwest::Response, AdapterRequestError> {
    let Some(adapter) = adapter(adapter_id) else {
        return Err(AdapterRequestError::new(
            None,
            None,
            "provider adapter is not registered",
        ));
    };
    relay_workspace_inference_stream_impl(adapter, request).await
}

/// Whether the adapter owning `adapter_id` accepts a streaming response
/// that arrives without a `text/event-stream` content type. Stream relays
/// outside this crate (the dashboard chat) must apply the same
/// adapter-aware gate as the gateway instead of a strict header check.
pub fn adapter_allows_missing_event_stream_content_type(adapter_id: &str) -> bool {
    adapter(adapter_id).is_some_and(|adapter| adapter.allows_missing_event_stream_content_type())
}
