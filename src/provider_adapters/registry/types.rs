//! Adapter-facing data types: capability flags, preset shape, discovery
//! and probe outcomes, and the request contexts adapters receive.
//!
//! The registration tables themselves live in [`super::catalog`]; this
//! module is only the vocabulary they and the adapter impls share.

use super::TestOutcomeKind;
use crate::{
    protocol::{Protocol, UpstreamProtocol},
    provider_adapters::AdapterServices,
};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
pub struct AdapterCapabilities {
    pub api_keys: bool,
    pub oauth_accounts: bool,
    pub local_usage_meter: bool,
    pub local_quota_tracking: bool,
    pub model_discovery: bool,
    pub usage_limits: bool,
    pub api_key_usage: bool,
    pub api_key_usage_status: &'static str,
    pub model_protocol_routing: bool,
    pub supported_upstream_protocols: &'static [&'static str],
    pub api_key_auth_assist: bool,
    pub model_catalog_authoritative: bool,
    pub event_stream_response: bool,
    pub auth_panel: Option<&'static str>,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ProviderCategory {
    Custom,
    // Reserved for a first-party provider preset; the catalog currently has none.
    #[allow(dead_code)]
    CloudApi,
    Gateway,
    Oauth,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ProviderLabel {
    // Labels are opt-in metadata; no built-in preset is currently verified for these tags.
    #[allow(dead_code)]
    Free,
    #[allow(dead_code)]
    FreeTier,
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct ProviderPreset {
    pub id: &'static str,
    pub adapter_id: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    pub category: ProviderCategory,
    pub labels: &'static [ProviderLabel],
    pub default_base_url: Option<&'static str>,
    pub default_logo_url: Option<&'static str>,
    pub default_model_prefix: Option<&'static str>,
    #[serde(skip_serializing)]
    pub default_models: &'static [&'static str],
    pub default_auth_type: &'static str,
    pub supported_auth_types: &'static [&'static str],
    pub default_preferred_protocol: &'static str,
    pub default_supported_protocols: &'static [&'static str],
    pub protocol_selectable: bool,
    pub capabilities: AdapterCapabilities,
}

pub enum ModelDiscoveryResult {
    Available {
        models: Vec<String>,
        protocols: BTreeMap<String, UpstreamProtocol>,
        truncated: bool,
    },
    Unsupported,
}

impl ModelDiscoveryResult {
    pub fn available(models: Vec<String>, truncated: bool) -> Self {
        Self::Available {
            models,
            protocols: BTreeMap::new(),
            truncated,
        }
    }
}

pub struct ProviderModelPage {
    pub models: Vec<String>,
    pub has_more: bool,
    pub next_cursor: Option<String>,
}

pub struct AdapterOAuthAccount {
    pub payload: Value,
    pub display_name: String,
}

/// A device-authorization grant shown to the operator while a provider signs in
/// without a redirect URI. The dashboard displays `user_code` next to
/// `verification_uri` and the adapter polls `device_code` until it is approved.
pub struct AdapterDeviceAuthorization {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: std::time::Duration,
    pub interval: std::time::Duration,
}

/// One device-authorization poll result.
pub enum AdapterDevicePoll {
    /// The operator has not approved the request yet.
    Pending,
    /// The upstream asked for a slower poll cadence.
    SlowDown,
    /// The operator denied the request; the flow cannot continue.
    Denied,
    /// The upstream grant expired; the flow must be restarted.
    Expired,
    Approved(AdapterOAuthAccount),
}

pub struct AdapterKeyTestOutcome {
    pub outcome: TestOutcomeKind,
    pub status: Option<u16>,
    pub message: String,
}

impl AdapterKeyTestOutcome {
    pub fn test_passed(&self) -> bool {
        self.outcome.passed()
    }
}

pub struct AdapterModelTestOutcome {
    pub outcome: TestOutcomeKind,
    pub status: Option<u16>,
    pub message: String,
    pub provider_response_body: Option<String>,
}

impl AdapterModelTestOutcome {
    pub fn test_passed(&self) -> bool {
        self.outcome.passed()
    }
}

pub struct ApiKeyAuthCallback {
    pub api_key: String,
    pub state: String,
    pub user_id: Option<String>,
    pub user_name: Option<String>,
    pub key_name: Option<String>,
}

pub struct AdapterModelTestRequest<'a> {
    pub services: &'a AdapterServices,
    pub base_url: &'a str,
    pub provider_id: &'a str,
    pub model: &'a str,
    pub auth_type: &'a str,
    pub auth_header: Option<&'a str>,
    pub custom_headers: &'a BTreeMap<String, String>,
    pub protocol: Protocol,
    pub credentials: &'a [Option<String>],
    /// The provider's bound proxy endpoints: index 0 is the selected endpoint
    /// and the rest are connect-error fallbacks. Empty when the provider has
    /// no proxy binding; the probe then builds the direct pinned client.
    pub proxy_endpoints: &'a [crate::security::egress::ProxyEgress],
}

pub struct AdapterApiKeyRequest<'a> {
    pub services: &'a AdapterServices,
    pub base_url: &'a str,
    pub auth_type: &'a str,
    pub auth_header: Option<&'a str>,
    pub custom_headers: &'a BTreeMap<String, String>,
    pub preferred_protocol: &'a str,
    pub credential: &'a str,
}

#[derive(Clone, Debug)]
pub struct OAuthRequestAuth {
    pub access_token: String,
    pub account_id: Option<String>,
    pub project_id: Option<String>,
}

pub struct UpstreamAuthContext<'a> {
    pub auth_type: &'a str,
    pub auth_header: Option<&'a str>,
    pub secret: Option<&'a str>,
    pub oauth_auth: Option<&'a OAuthRequestAuth>,
    pub session_id: &'a str,
    pub protocol: UpstreamProtocol,
    pub model: Option<&'a str>,
}

pub struct AdapterRequestContext<'a> {
    pub services: &'a AdapterServices,
    pub base_url: &'a str,
    pub adapter_base_url_override: Option<&'a str>,
    pub model: &'a str,
    pub request_id: &'a str,
    pub streaming: bool,
    pub auth: UpstreamAuthContext<'a>,
}
