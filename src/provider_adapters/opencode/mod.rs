use super::*;

mod auth;
mod catalog;
mod client;
mod routing;
#[cfg(test)]
mod tests;
mod usage;

use auth::{
    apply_opencode_auth, apply_opencode_session_header, inject_opencode_go_reasoning_content,
    strip_opencode_boolean_reasoning, validate_opencode_config,
};
use client::{apply_client_identity, apply_fingerprint_tools, fingerprint_headers};
use routing::{google_generate_content_endpoint, open_code_aux_endpoint, open_code_endpoint};
use usage::fetch_opencode_go_usage;
#[cfg(test)]
use usage::parse_opencode_go_usage;

pub(super) struct OpenCodeGoAdapter;
pub(super) struct OpenCodeZenAdapter;

pub(super) static OPENCODE_GO_ADAPTER: OpenCodeGoAdapter = OpenCodeGoAdapter;
pub(super) static OPENCODE_ZEN_ADAPTER: OpenCodeZenAdapter = OpenCodeZenAdapter;

impl ProviderAdapter for OpenCodeGoAdapter {
    fn adapter_id(&self) -> &'static str {
        OPENCODE_GO_ADAPTER_ID
    }
}

impl EndpointAdapter for OpenCodeGoAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        adapter_base_url_override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        self.upstream_endpoint(
            adapter_base_url_override.unwrap_or(base_url),
            protocol.into(),
            "",
            false,
            None,
        )
    }

    fn upstream_endpoint(
        &self,
        base_url: &str,
        protocol: UpstreamProtocol,
        _model: &str,
        _streaming: bool,
        adapter_base_url_override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        open_code_endpoint(adapter_base_url_override.unwrap_or(base_url), protocol)
    }

    fn model_list_endpoint(&self, base_url: &str) -> Result<reqwest::Url, String> {
        open_code_aux_endpoint(base_url, "models")
    }

    fn model_upstream_protocol(&self, model: &str) -> Option<UpstreamProtocol> {
        routing::go_model_protocol(model)
    }

    fn validate_config(
        &self,
        preset: &ProviderPreset,
        auth_type: &str,
        _base_url: &str,
        preferred_protocol: &str,
        supported_protocols: &[String],
        _api_keys_present: bool,
    ) -> Result<(), &'static str> {
        validate_opencode_config(
            preset,
            auth_type,
            preferred_protocol,
            supported_protocols,
            false,
        )
    }
}

impl BodyAdapter for OpenCodeGoAdapter {
    fn prepare_body(&self, body: &mut Value, _request_id: &str) {
        strip_opencode_boolean_reasoning(body);
    }

    fn prepare_upstream_request<'a>(
        &'a self,
        context: AdapterRequestContext<'a>,
        body: &'a mut Value,
    ) -> AdapterFuture<'a, Result<AdapterRequestPreparation, AdapterRequestError>> {
        Box::pin(async move {
            if context.auth.protocol == UpstreamProtocol::ChatCompletions {
                inject_opencode_go_reasoning_content(context.model, body);
            }
            Ok(AdapterRequestPreparation::default())
        })
    }

    fn apply_client_headers(
        &self,
        request: reqwest::RequestBuilder,
        client_headers: &HeaderMap,
    ) -> reqwest::RequestBuilder {
        apply_client_identity(request, client_headers)
    }
}

impl RequestAuthAdapter for OpenCodeGoAdapter {
    fn apply_upstream_request_auth(
        &self,
        request: reqwest::RequestBuilder,
        auth: UpstreamAuthContext<'_>,
    ) -> Result<reqwest::RequestBuilder, String> {
        apply_opencode_auth(request, auth, false)
    }
}

impl DiscoveryAdapter for OpenCodeGoAdapter {
    fn discovered_model_protocol(&self, entry: &Value) -> Option<UpstreamProtocol> {
        catalog::discovered_model_protocol(OPENCODE_GO_ADAPTER_ID, entry)
    }

    fn allows_catalog_passthrough(&self) -> bool {
        true
    }

    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

impl CredentialPolicyAdapter for OpenCodeGoAdapter {
    fn on_auth_rejection(&self, status: http::StatusCode) -> RetryAction {
        match status {
            http::StatusCode::UNAUTHORIZED | http::StatusCode::FORBIDDEN => {
                RetryAction::RetrySameCredential {
                    delay: std::time::Duration::from_millis(500),
                }
            }
            _ => RetryAction::Failover,
        }
    }
}

impl UsageAdapter for OpenCodeGoAdapter {
    fn fetch_api_key_usage<'a>(
        &'a self,
        state: &'a AdapterServices,
        base_url: &'a str,
        credential: &'a str,
    ) -> AdapterFuture<'a, Result<ProviderUsageSnapshot, String>> {
        Box::pin(fetch_opencode_go_usage(state, base_url, credential))
    }
}

impl ProviderAdapter for OpenCodeZenAdapter {
    fn adapter_id(&self) -> &'static str {
        OPENCODE_ZEN_ADAPTER_ID
    }
}

impl EndpointAdapter for OpenCodeZenAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        adapter_base_url_override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        self.upstream_endpoint(
            adapter_base_url_override.unwrap_or(base_url),
            protocol.into(),
            "",
            false,
            None,
        )
    }

    fn upstream_endpoint(
        &self,
        base_url: &str,
        protocol: UpstreamProtocol,
        model: &str,
        streaming: bool,
        adapter_base_url_override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        let base = adapter_base_url_override.unwrap_or(base_url);
        if protocol == UpstreamProtocol::GoogleGenerateContent {
            return google_generate_content_endpoint(base, model, streaming);
        }
        open_code_endpoint(base, protocol)
    }

    fn model_list_endpoint(&self, base_url: &str) -> Result<reqwest::Url, String> {
        open_code_aux_endpoint(base_url, "models")
    }

    fn model_upstream_protocol(&self, model: &str) -> Option<UpstreamProtocol> {
        routing::zen_model_protocol(model)
    }

    fn validate_config(
        &self,
        preset: &ProviderPreset,
        auth_type: &str,
        _base_url: &str,
        preferred_protocol: &str,
        supported_protocols: &[String],
        _api_keys_present: bool,
    ) -> Result<(), &'static str> {
        validate_opencode_config(
            preset,
            auth_type,
            preferred_protocol,
            supported_protocols,
            true,
        )
    }
}

impl BodyAdapter for OpenCodeZenAdapter {
    fn prepare_body(&self, body: &mut Value, _request_id: &str) {
        strip_opencode_boolean_reasoning(body);
    }

    /// OpenCode's free tier refuses a request that does not carry the official
    /// client's identity, so Zen declares that identity and the tool quartet the
    /// upstream requires. See [`client`] for the contract.
    ///
    /// These headers must not carry `Authorization`: every send path applies
    /// `apply_upstream_request_auth` after this preparation, and reqwest appends
    /// rather than replaces headers, so an authorization placed here would be
    /// sent twice — a duplicate `Authorization` header that Cloudflare's edge
    /// rejects with a bare HTTP 400 before the request reaches the upstream.
    fn prepare_upstream_request<'a>(
        &'a self,
        context: AdapterRequestContext<'a>,
        body: &'a mut Value,
    ) -> AdapterFuture<'a, Result<AdapterRequestPreparation, AdapterRequestError>> {
        Box::pin(async move {
            // The canonical session is derived from the caller-derived session
            // seed, so a retry or a later turn of one conversation reuses the
            // same upstream session. These headers are applied after the caller
            // headers, which is what makes the session canonical.
            let headers = fingerprint_headers(context.auth.session_id, context.request_id);
            apply_fingerprint_tools(body, context.auth.protocol);
            Ok(AdapterRequestPreparation::new(headers, None, None))
        })
    }

    fn apply_client_headers(
        &self,
        request: reqwest::RequestBuilder,
        client_headers: &HeaderMap,
    ) -> reqwest::RequestBuilder {
        apply_client_identity(
            apply_opencode_session_header(request, client_headers),
            client_headers,
        )
    }
}

impl RequestAuthAdapter for OpenCodeZenAdapter {
    fn apply_upstream_request_auth(
        &self,
        request: reqwest::RequestBuilder,
        auth: UpstreamAuthContext<'_>,
    ) -> Result<reqwest::RequestBuilder, String> {
        apply_opencode_auth(request, auth, true)
    }
}

impl DiscoveryAdapter for OpenCodeZenAdapter {
    fn discovered_model_protocol(&self, entry: &Value) -> Option<UpstreamProtocol> {
        catalog::discovered_model_protocol(OPENCODE_ZEN_ADAPTER_ID, entry)
    }

    fn allows_catalog_passthrough(&self) -> bool {
        true
    }

    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

impl CredentialPolicyAdapter for OpenCodeZenAdapter {
    fn on_auth_rejection(&self, status: http::StatusCode) -> RetryAction {
        match status {
            http::StatusCode::UNAUTHORIZED | http::StatusCode::FORBIDDEN => {
                RetryAction::RetrySameCredential {
                    delay: std::time::Duration::from_millis(500),
                }
            }
            _ => RetryAction::Failover,
        }
    }
}

impl ProbeAdapter for OpenCodeZenAdapter {
    /// The Zen free tier answers a non-streaming inference with HTTP 403
    /// `FreeTierError` even when the rest of the request matches the client
    /// contract, so the probe asks for an event stream.
    fn probe_requires_event_stream(&self) -> bool {
        true
    }
}

impl ProbeAdapter for OpenCodeGoAdapter {}

impl EventStreamAdapter for OpenCodeGoAdapter {}

impl OAuthAdapter for OpenCodeGoAdapter {}

impl ApiKeyAuthAssistAdapter for OpenCodeGoAdapter {}

impl EventStreamAdapter for OpenCodeZenAdapter {}

impl OAuthAdapter for OpenCodeZenAdapter {}

impl UsageAdapter for OpenCodeZenAdapter {}

impl ApiKeyAuthAssistAdapter for OpenCodeZenAdapter {}
