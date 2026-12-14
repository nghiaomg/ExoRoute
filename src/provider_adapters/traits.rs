//! Capability traits for provider adapters (I-01).
//!
//! [`ProviderAdapter`](super::ProviderAdapter) is the small facade every
//! registered adapter implements: identity plus the gateway lifecycle hooks
//! (endpoint, body preparation, request auth, local transport) that exist
//! for all 44 adapters. Behaviour only some adapters have lives in one of
//! the narrow capability traits below, each with a default "unsupported"
//! implementation so an adapter opts in by overriding exactly the methods
//! it supports — and the typed outcome (for example
//! [`AdapterError::Unsupported`]) replaces the old practice of returning a
//! failed probe outcome with an error-shaped message (L-01, L-03, L-10).
//!
//! A caller that needs only discovery, say, names
//! `&dyn DiscoveryAdapter` instead of the whole facade.

use super::*;
use crate::config::UpstreamSettings;
use http::{HeaderMap, StatusCode};
use serde_json::Value;
use std::{future::Future, pin::Pin, time::Duration};

/// Boxed adapter future; the one alias every capability trait returns.
pub(crate) type AdapterFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// Typed adapter failure. [`AdapterError::Unsupported`] is the typed form of
/// "this adapter does not implement that capability" (L-10): callers can
/// branch on it without string matching, while the payload keeps the same
/// human-readable message the string form used to carry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AdapterError {
    Unsupported(&'static str),
    Message(String),
}

impl AdapterError {
    pub fn unsupported(message: &'static str) -> Self {
        Self::Unsupported(message)
    }

    pub fn message(&self) -> &str {
        match self {
            Self::Unsupported(message) => message,
            Self::Message(message) => message,
        }
    }
}

impl std::fmt::Display for AdapterError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(self.message())
    }
}

impl std::error::Error for AdapterError {}

impl From<String> for AdapterError {
    fn from(message: String) -> Self {
        Self::Message(message)
    }
}

impl From<&'static str> for AdapterError {
    fn from(message: &'static str) -> Self {
        Self::Message(message.to_owned())
    }
}

/// Typed result of one model or credential probe (L-03). `Unsupported`
/// means the adapter does not implement the probe at all; `Failed` means it
/// ran and the upstream verdict was negative. Both serialise to the same
/// `test_passed: false` JSON the dashboard already consumes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TestOutcomeKind {
    Passed,
    Failed,
    Unsupported,
}

/// Whether a probe outcome is a pass. `Unsupported` is not a failure of the
/// credential — it is the absence of a probe — but every existing caller
/// treats it as "not passed", and that behaviour is preserved here.
impl TestOutcomeKind {
    pub fn passed(self) -> bool {
        matches!(self, Self::Passed)
    }
}

/// One request sent through an adapter-owned transport (O-03). Bundling the
/// nine positional parameters of the old `send_local_upstream_request`
/// keeps each local transport's signature stable when the gateway adds an
/// input: one struct changes, three transport functions do not.
#[derive(Clone, Copy)]
pub struct LocalTransportRequest<'a> {
    pub services: &'a AdapterServices,
    pub upstream_body: &'a Value,
    pub model: &'a str,
    pub request_id: &'a str,
    pub streaming: bool,
    pub request_timeout: Duration,
    pub credential_secret: Option<&'a str>,
    pub oauth_auth: Option<&'a OAuthRequestAuth>,
}

/// What the gateway should do after an upstream auth rejection (L-07).
/// [`RetryAction::Failover`] is the default: rotate to the next credential.
/// [`RetryAction::RetrySameCredential`] re-sends once with a fresh session —
/// the OpenCode behaviour that used to be hard-coded in the gateway send
/// path behind an `adapter_id ==` check.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RetryAction {
    #[default]
    Failover,
    RetrySameCredential {
        delay: Duration,
    },
}

/// Discovery and probing of models and credentials. All methods default to
/// the honest unsupported answer; adapters override only what they serve.
pub trait DiscoveryAdapter: Sync {
    fn discover_api_key_models<'a>(
        &'a self,
        _request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(async { Ok(ModelDiscoveryResult::Unsupported) })
    }

    fn has_public_model_catalog(&self) -> bool {
        false
    }

    /// Whether live-published models that are not yet in the stored catalog
    /// may route straight through this provider (O-04). The default is no:
    /// only adapters whose catalog updates continuously (OpenCode's routed
    /// models, Antigravity's account-scoped ids) opt in.
    fn allows_catalog_passthrough(&self) -> bool {
        false
    }
}

/// Narrow composite for generic model discovery: the pipeline needs only
/// the model-list endpoint and request auth, never the whole facade.
/// Every registered adapter satisfies it through `ProviderAdapter`.
pub trait ModelDiscoveryEndpoint: EndpointAdapter + RequestAuthAdapter {}

impl<T: ProviderAdapter> ModelDiscoveryEndpoint for T {}

/// Narrow composite for the shared OAuth model-probe pipeline: endpoint,
/// body preparation, and request auth only. The caller resolves OAuth
/// credentials separately through `OAuthAdapter`.
pub trait OAuthModelProbe:
    EndpointAdapter + BodyAdapter + RequestAuthAdapter + EventStreamAdapter + OAuthAdapter
{
    fn adapter_id(&self) -> &'static str;
}

impl<T: ProviderAdapter> OAuthModelProbe for T {
    fn adapter_id(&self) -> &'static str {
        ProviderAdapter::adapter_id(self)
    }
}

/// Narrow composite for one gateway attempt: endpoint resolution,
/// event-stream detection/decoding, request auth, response shaping,
/// and credential-rejection policy - the exact surface the execution
/// pipeline touches. Discovery/probe/usage capabilities stay out, so
/// gateway call sites name this trait instead of the whole facade.
/// Every registered adapter satisfies it through `ProviderAdapter`.
pub trait GatewayAttemptAdapter:
    EndpointAdapter + BodyAdapter + RequestAuthAdapter + EventStreamAdapter + CredentialPolicyAdapter
{
    fn wants_event_stream(&self) -> bool;
    fn adapter_id(&self) -> &'static str;
}

impl<T: ProviderAdapter> GatewayAttemptAdapter for T {
    fn adapter_id(&self) -> &'static str {
        ProviderAdapter::adapter_id(self)
    }
    fn wants_event_stream(&self) -> bool {
        ProviderAdapter::wants_event_stream(self)
    }
}

/// Credential and model probes. The default implementations run the shared
/// probe pipeline in `model_test`; adapters override only for a genuinely
/// different upstream contract (a session handshake, a usage endpoint).
/// Internal helper giving `ProbeAdapter` defaults access to the concrete
/// adapter as a `ProviderAdapter` trait object without a cyclic supertrait
/// bound (a `ProbeAdapter: ProviderAdapter` supertrait would cycle with the
/// facade's own supertrait list).
pub trait ProbeSeal: Sync {
    fn as_provider_adapter(&self) -> &dyn ProviderAdapter;
}

impl<T: ProviderAdapter> ProbeSeal for T {
    fn as_provider_adapter(&self) -> &dyn ProviderAdapter {
        self
    }
}

pub trait ProbeAdapter: ProbeSeal {
    fn test_api_key_credential<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, AdapterKeyTestOutcome> {
        Box::pin(test_api_key_credential_impl(
            self.as_provider_adapter(),
            request,
        ))
    }

    fn test_api_key_model<'a>(
        &'a self,
        request: AdapterModelTestRequest<'a>,
    ) -> AdapterFuture<'a, AdapterModelTestOutcome> {
        Box::pin(test_api_key_model_impl(self.as_provider_adapter(), request))
    }

    /// Whether the model probe must ask this upstream for an event stream.
    ///
    /// The probe answers "are these credentials and this model usable here",
    /// so it sends the smallest request the upstream accepts. Some free
    /// tiers refuse a non-streaming inference outright, which would report a
    /// healthy credential as failing, so those adapters opt in and the probe
    /// validates the first event stream instead of a JSON body.
    ///
    /// Deliberately separate from [`EventStreamAdapter::wants_event_stream`]:
    /// an adapter can require a streaming probe without owning gateway-side
    /// aggregation of event-stream responses.
    fn probe_requires_event_stream(&self) -> bool {
        false
    }
}

/// Decoding of adapter-owned event-stream responses. An adapter implements
/// this trait only when the gateway must aggregate its always-streaming
/// responses for non-streaming clients (L-06): `wants_event_stream` and
/// `read_event_stream` then exist together or not at all.
pub trait EventStreamAdapter: Sync {
    fn read_event_stream<'a>(
        &'a self,
        _response: reqwest::Response,
        _max_bytes: usize,
    ) -> AdapterFuture<'a, Result<Value, AdapterSseError>> {
        Box::pin(async {
            Err(AdapterSseError::new(
                "provider adapter does not support event-stream response decoding",
                false,
            ))
        })
    }

    /// Some upstreams return a correctly framed event stream without the
    /// `Content-Type` header. Adapters opt in only when their decoder
    /// validates the stream framing and terminal payload.
    fn allows_missing_event_stream_content_type(&self) -> bool {
        false
    }
}

/// OAuth and device-authorization sign-in. Every method defaults to the
/// typed [`AdapterError::Unsupported`] (L-10); an adapter opts into exactly
/// the flow it serves (authorization-code redirect, device grant, or both).
pub trait OAuthAdapter: Sync {
    fn authorization_url(
        &self,
        _state: &str,
        _challenge: &str,
        _redirect_uri: Option<&str>,
    ) -> Result<String, String> {
        Err(AdapterError::Unsupported("provider adapter does not support OAuth").to_string())
    }

    /// Whether this adapter signs in with a device-authorization grant
    /// instead of an authorization-code redirect. Callers branch on this
    /// before generating PKCE state or binding the loopback callback
    /// listener.
    fn uses_device_authorization(&self) -> bool {
        false
    }

    /// Requests a device-authorization grant for the provider row
    /// `base_url`. Adapters that return a grant do not use
    /// [`Self::authorization_url`] or a redirect URI; the operator approves
    /// the displayed code in the provider's own page instead. The base URL
    /// is the row's own endpoint so a self-hosted deployment signs in
    /// against the host it routes to.
    fn start_device_authorization<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _base_url: &'a str,
    ) -> AdapterFuture<'a, Result<AdapterDeviceAuthorization, String>> {
        Box::pin(async {
            Err(
                AdapterError::Unsupported("provider adapter does not support device authorization")
                    .to_string(),
            )
        })
    }

    /// Polls a device-authorization grant. Called only for a flow created by
    /// [`Self::start_device_authorization`] and with the same base URL that
    /// started it.
    fn poll_device_authorization<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _base_url: &'a str,
        _device_code: &'a str,
    ) -> AdapterFuture<'a, Result<AdapterDevicePoll, String>> {
        Box::pin(async {
            Err(
                AdapterError::Unsupported("provider adapter does not support device authorization")
                    .to_string(),
            )
        })
    }

    fn supports_custom_oauth_redirect_uri(&self) -> bool {
        false
    }

    fn pkce_challenge(&self, _verifier: &str) -> Result<String, String> {
        Err(AdapterError::Unsupported("provider adapter does not support OAuth").to_string())
    }

    fn exchange_oauth_code<'a>(
        &'a self,
        _code: &'a str,
        _verifier: &'a str,
        _redirect_uri: &'a str,
        _connect_timeout: Duration,
        _request_timeout: Duration,
        _upstream: UpstreamSettings,
    ) -> AdapterFuture<'a, Result<AdapterOAuthAccount, String>> {
        Box::pin(async {
            Err(AdapterError::Unsupported("provider adapter does not support OAuth").to_string())
        })
    }

    fn resolve_oauth_request_auth<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _credential_id: &'a str,
    ) -> AdapterFuture<'a, Result<Option<OAuthRequestAuth>, String>> {
        Box::pin(async { Ok(None) })
    }

    fn discover_oauth_models<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _credential_id: &'a str,
    ) -> AdapterFuture<'a, Result<Vec<String>, String>> {
        Box::pin(async {
            Err(AdapterError::Unsupported(
                "provider adapter does not support OAuth model discovery",
            )
            .to_string())
        })
    }

    fn test_oauth_model<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _base_url: &'a str,
        _model: &'a str,
        _credential_id: &'a str,
    ) -> AdapterFuture<'a, AdapterModelTestOutcome> {
        Box::pin(async {
            AdapterModelTestOutcome {
                outcome: TestOutcomeKind::Unsupported,
                status: None,
                message: "provider adapter does not support OAuth model tests".to_owned(),
                provider_response_body: None,
            }
        })
    }

    fn save_oauth_account<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _provider_id: &'a str,
        _account: AdapterOAuthAccount,
    ) -> AdapterFuture<'a, Result<(), String>> {
        Box::pin(async {
            Err(
                AdapterError::Unsupported("provider adapter account storage is unavailable")
                    .to_string(),
            )
        })
    }

    /// Some OAuth providers return a self-contained callback payload without
    /// echoing the generated OAuth state. Adapters must validate the payload
    /// before opting into the narrowly-scoped loopback fallback.
    fn accepts_embedded_oauth_callback_without_state(&self, _code: &str) -> bool {
        false
    }
}

/// Usage and quota reporting for stored credentials.
pub trait UsageAdapter: Sync {
    fn fetch_oauth_usage<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _credential_id: &'a str,
    ) -> AdapterFuture<'a, Result<ProviderUsageSnapshot, String>> {
        Box::pin(async {
            Err(
                AdapterError::Unsupported("provider adapter does not support usage limits")
                    .to_string(),
            )
        })
    }

    fn fetch_api_key_usage<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _base_url: &'a str,
        _credential: &'a str,
    ) -> AdapterFuture<'a, Result<ProviderUsageSnapshot, String>> {
        Box::pin(async {
            Err(
                AdapterError::Unsupported("provider adapter does not support API-key usage limits")
                    .to_string(),
            )
        })
    }
}

/// API-key sign-in assistance: a dashboard flow that hands the operator an
/// assisted sign-in URL and parses the callback payload back into a key.
pub trait ApiKeyAuthAssistAdapter: Sync {
    fn api_key_auth_assist_start_url(
        &self,
        _callback_url: &str,
        _state: &str,
    ) -> Result<String, String> {
        Err(AdapterError::Unsupported(
            "provider adapter does not support API-key sign-in assistance",
        )
        .to_string())
    }

    fn api_key_auth_assist_origins(&self) -> &'static [&'static str] {
        &[]
    }

    fn parse_api_key_auth_callback(&self, _body: &[u8]) -> Result<ApiKeyAuthCallback, String> {
        Err(AdapterError::Unsupported(
            "provider adapter does not support API-key sign-in callbacks",
        )
        .to_string())
    }
}

/// Credential-rejection policy and repair. The defaults keep the safe
/// gateway behaviour (401 invalidates; 401/403/429 are key rejections); an
/// adapter overrides only with its own evidence (L-09). Repair defaults to
/// "not repaired", which hands the credential back to the standard
/// invalidation path.
pub trait CredentialPolicyAdapter: Sync {
    fn retry_upstream_response_as_key_rejection(&self) -> bool {
        true
    }

    fn is_key_rejection_status(&self, status: StatusCode) -> bool {
        matches!(
            status,
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN | StatusCode::TOO_MANY_REQUESTS
        )
    }

    /// Whether this response proves the saved API credential itself is
    /// unusable. A forbidden response can be model-, project-, or
    /// policy-specific, so it must not disable a key by default. Adapters
    /// override only when they can identify a permanent credential-level
    /// rejection.
    fn should_mark_api_key_invalid(&self, status: StatusCode, _error_message: &str) -> bool {
        status == StatusCode::UNAUTHORIZED
    }

    /// Gives the adapter a chance to repair a credential the upstream
    /// rejected instead of letting the gateway mark it invalid and drop it
    /// from rotation. Return `true` only when the credential was repaired
    /// in place and must stay usable; `false` keeps the standard
    /// invalidation and failover behaviour.
    fn repair_rejected_credential<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _provider_id: &'a str,
        _credential_id: &'a str,
        _status: StatusCode,
    ) -> AdapterFuture<'a, bool> {
        Box::pin(async { false })
    }

    /// What to do when the upstream rejects this credential (L-07). The
    /// default rotates to the next credential. An adapter whose session is
    /// the problem rather than the credential asks for one same-credential
    /// retry with a fresh session after `delay`.
    fn on_auth_rejection(&self, status: StatusCode) -> RetryAction {
        let _ = status;
        RetryAction::Failover
    }

    /// Whether this status is a quota rejection rather than a credential
    /// rejection (L-08). The default recognises 429 only.
    fn is_quota_rejection(&self, status: StatusCode) -> bool {
        status == StatusCode::TOO_MANY_REQUESTS
    }

    /// Records a quota rejection against the credential (L-08). Called only
    /// when [`Self::is_quota_rejection`] held. The default is a no-op;
    /// adapters that keep per-account quota state (Antigravity) record the
    /// cooldown and run their own bookkeeping here instead of in gateway
    /// files.
    fn on_quota_rejection<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _provider_id: &'a str,
        _credential_id: Option<&'a str>,
        _model: &'a str,
        _retry_after: Option<&'a http::HeaderValue>,
    ) -> AdapterFuture<'a, ()> {
        Box::pin(async {})
    }

    /// Clears quota state after a successful response (L-08). The default is
    /// a no-op.
    fn on_success_clear_breaker<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _provider_id: &'a str,
        _credential_id: Option<&'a str>,
        _model: &'a str,
    ) -> AdapterFuture<'a, ()> {
        Box::pin(async {})
    }

    /// Whether a credential must be skipped right now because the account
    /// is in a quota cooldown for `model` (L-08). The default never skips:
    /// only adapters that keep per-account quota state (Antigravity)
    /// override this.
    fn quota_cooldown_blocks<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _provider_id: &'a str,
        _credential_id: &'a str,
        _model: &'a str,
    ) -> AdapterFuture<'a, bool> {
        Box::pin(async { false })
    }
}

/// The gateway-facing endpoint/body/auth behaviour every adapter shares.
/// This is the one trait a new adapter must implement fully; everything
/// optional lives in the capability traits above.
/// Endpoint routing and configuration validation: where requests go and
/// whether a stored row is a valid configuration for this adapter.
pub trait EndpointAdapter: Sync {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        adapter_base_url_override: Option<&str>,
    ) -> Result<reqwest::Url, String>;

    fn upstream_endpoint(
        &self,
        base_url: &str,
        protocol: UpstreamProtocol,
        _model: &str,
        _streaming: bool,
        adapter_base_url_override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        let client_protocol = protocol.client_protocol().ok_or_else(|| {
            AdapterError::Unsupported(
                "provider adapter does not support the selected upstream protocol",
            )
            .to_string()
        })?;
        self.endpoint(base_url, client_protocol, adapter_base_url_override)
    }

    /// The upstream protocol this adapter routes a model to when the
    /// provider row does not pin one. The default is no per-model routing;
    /// adapters with a documented model-to-protocol table (OpenCode)
    /// override it (O-08).
    fn model_upstream_protocol(&self, _model: &str) -> Option<UpstreamProtocol> {
        None
    }

    fn model_list_endpoint(&self, base_url: &str) -> Result<reqwest::Url, String> {
        provider_models_url(base_url)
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
        if !preset.supported_auth_types.contains(&auth_type) {
            return Err("authentication type is not supported by this provider adapter");
        }
        // L-11: protocol fitness is part of the shared contract, checked
        // against the preset's declared upstream protocols instead of each
        // adapter restating its own list.
        let declared: Vec<&str> = preset.capabilities.supported_upstream_protocols.to_vec();
        if supported_protocols.is_empty()
            || !supported_protocols.contains(&preferred_protocol.to_owned())
            || supported_protocols
                .iter()
                .any(|protocol| !declared.contains(&protocol.as_str()))
        {
            return Err("protocol is not supported by this provider adapter");
        }
        Ok(())
    }
}

/// Request-body and response shaping plus client-header handling.
pub trait BodyAdapter: Sync {
    /// Adapter-specific work after request conversion but before the
    /// upstream body is serialised. The default is a no-op (O-12): an
    /// adapter overrides it only when it really rewrites the body.
    fn prepare_body(&self, _body: &mut Value, _request_id: &str) {}

    fn normalize_response(&self, value: Value) -> Result<Value, String> {
        Ok(value)
    }

    fn apply_client_headers(
        &self,
        request: reqwest::RequestBuilder,
        _client_headers: &HeaderMap,
    ) -> reqwest::RequestBuilder {
        request
    }

    fn prepare_images<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _body: &'a mut Value,
    ) -> AdapterFuture<'a, Result<(), String>> {
        Box::pin(async { Ok(()) })
    }

    /// Adapter-specific preparation after conversion: headers and body
    /// rewrites that need stored state (session, signature, project).
    fn prepare_upstream_request<'a>(
        &'a self,
        _context: AdapterRequestContext<'a>,
        _body: &'a mut Value,
    ) -> AdapterFuture<'a, Result<AdapterRequestPreparation, AdapterRequestError>> {
        Box::pin(async { Ok(AdapterRequestPreparation::default()) })
    }

    fn finish_upstream_request<'a>(
        &'a self,
        _state: &'a AdapterServices,
        _preparation: AdapterRequestPreparation,
        _auth: UpstreamAuthContext<'a>,
        _status: Option<StatusCode>,
    ) -> AdapterFuture<'a, ()> {
        Box::pin(async {})
    }
}

/// How a credential (API key or OAuth account) authenticates one request.
pub trait RequestAuthAdapter: Sync {
    fn apply_request_auth(
        &self,
        mut request: reqwest::RequestBuilder,
        auth_type: &str,
        auth_header: Option<&str>,
        secret: Option<&str>,
        oauth_auth: Option<&OAuthRequestAuth>,
        _session_id: &str,
    ) -> Result<reqwest::RequestBuilder, String> {
        if oauth_auth.is_some() {
            return Err(AdapterError::Unsupported(
                "provider adapter OAuth request authentication is unavailable",
            )
            .to_string());
        }
        let Some(secret) = secret else {
            return Ok(request);
        };
        match auth_type {
            "none" => {}
            "bearer" => request = request.bearer_auth(secret),
            "header" => {
                let name = auth_header.ok_or("provider auth header is missing")?;
                let name = egress::provider_auth_header_name(name)?;
                let value = HeaderValue::from_str(secret)
                    .map_err(|_| "provider credential contains invalid header characters")?;
                request = request.header(name, value);
            }
            other => return Err(format!("unsupported provider auth type: {other}")),
        }
        Ok(request)
    }

    fn apply_upstream_request_auth(
        &self,
        request: reqwest::RequestBuilder,
        auth: UpstreamAuthContext<'_>,
    ) -> Result<reqwest::RequestBuilder, String> {
        self.apply_request_auth(
            request,
            auth.auth_type,
            auth.auth_header,
            auth.secret,
            auth.oauth_auth,
            auth.session_id,
        )
    }
}

/// The gateway-facing facade every registered adapter implements: identity,
/// event-stream aggregation choice, local transport, and capability flags.
/// All other behaviour lives in the capability traits above.
pub trait ProviderAdapter:
    EndpointAdapter
    + BodyAdapter
    + RequestAuthAdapter
    + DiscoveryAdapter
    + ProbeAdapter
    + EventStreamAdapter
    + OAuthAdapter
    + UsageAdapter
    + ApiKeyAuthAssistAdapter
    + CredentialPolicyAdapter
{
    fn adapter_id(&self) -> &'static str;

    /// Whether the gateway must aggregate this adapter's always-streaming
    /// responses for non-streaming clients. Derived from the preset's
    /// `event_stream_response` capability so the flag and the behaviour
    /// cannot drift apart (L-06); only adapters that also implement
    /// [`EventStreamAdapter::read_event_stream`] may declare it.
    fn wants_event_stream(&self) -> bool {
        capabilities(self.adapter_id())
            .is_some_and(|capabilities| capabilities.event_stream_response)
    }

    /// The adapter-owned transport, if any (O-03). `None` is the default:
    /// the gateway sends through its shared HTTP path. An adapter that owns
    /// its transport (a local CLI process, a binary framing the shared path
    /// cannot express) overrides this one method; the registry never needs
    /// a new branch for a new transport.
    fn local_transport(
        &self,
    ) -> Option<fn(LocalTransportRequest<'_>) -> AdapterFuture<'_, Result<reqwest::Response, String>>>
    {
        None
    }

    /// Whether this adapter's rows store OAuth account credentials rather
    /// than API keys. Derived from the preset capabilities, the same single
    /// source every other capability flag reads.
    fn requires_oauth_accounts(&self) -> bool {
        capabilities(self.adapter_id()).is_some_and(|capabilities| capabilities.oauth_accounts)
    }

    /// Whether a credential row with no `credential_type` field belongs to
    /// this adapter's OAuth store (legacy rows written before the field
    /// existed). Only Codex wrote such rows; every other adapter answers
    /// `false` (O-04).
    fn legacy_rows_are_oauth(&self) -> bool {
        false
    }

    /// Whether importing OAuth models should prune models the upstream no
    /// longer returns (O-04). The default keeps every stored model; only
    /// Antigravity, whose catalog is account-scoped, prunes.
    fn prunes_stale_oauth_models(&self) -> bool {
        false
    }
}
