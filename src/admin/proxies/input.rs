//! Request and response shapes for proxies.

use super::*;

fn yes() -> bool {
    true
}

fn priority() -> String {
    "priority".to_owned()
}

/// One endpoint as the API reads and writes it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(in crate::admin) struct ProxyEndpointInput {
    /// Stable identity for secret preservation when the displayed order changes.
    #[serde(default)]
    pub endpoint_id: String,
    /// A proxy server URL. Accepts `host:port`, `http://`, and `https://`.
    #[serde(default)]
    pub url: Option<String>,
    /// Set for an embedded proxy; mutually exclusive with `url`.
    #[serde(default)]
    pub ref_proxy_id: Option<String>,
    #[serde(default)]
    pub username: Option<String>,
    /// Plaintext on input, encrypted at rest, and never returned on read.
    #[serde(default, skip_serializing)]
    pub secret: Option<String>,
    /// Ciphertext is populated server-side before storage.
    #[serde(skip)]
    pub(super) secret_ciphertext: Option<Vec<u8>>,
    /// Whether a stored endpoint has a password, so the editor can show it
    /// without ever receiving the value.
    #[serde(default)]
    pub has_secret: bool,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub priority: u32,
    #[serde(default = "yes")]
    pub enabled: bool,
}

impl ProxyEndpointInput {
    pub(super) fn normalized_reference(&self) -> Option<&str> {
        self.ref_proxy_id
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
    }

    pub(super) fn normalized_url(&self) -> Result<String, StorageError> {
        normalize_proxy_url(self.url.as_deref().unwrap_or_default())
            .map_err(|message| StorageError::Invalid(message.to_owned()))
    }

    pub(super) fn credential_is_set(&self) -> bool {
        self.username
            .as_deref()
            .is_some_and(|value| !value.trim().is_empty())
            || self
                .secret
                .as_deref()
                .is_some_and(|value| !value.is_empty())
    }
}

#[derive(Debug, Default, Deserialize)]
pub(in crate::admin) struct ProxyInput {
    #[serde(default)]
    pub id: String,
    pub name: String,
    #[serde(default = "priority")]
    pub strategy: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub endpoints: Vec<ProxyEndpointInput>,
}

/// Outcome counts of the last process-local live-check, exposed on
/// `ProxyView.last_check` so the existing list endpoint drives the chips.
#[derive(Debug, Serialize)]
pub(in crate::admin) struct ProxyLastCheck {
    pub(super) checked_at: u64,
    pub(super) live_count: usize,
    pub(super) die_count: usize,
    pub(super) unavailable_count: usize,
}

#[derive(Debug, Serialize)]
pub(in crate::admin) struct ProxyView {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) strategy: String,
    pub(super) enabled: bool,
    pub(super) created_at: String,
    pub(super) updated_at: String,
    pub(super) endpoints: Vec<ProxyEndpointInput>,
    /// Providers currently bound to this proxy, so the editor can warn before a
    /// delete is blocked.
    pub(super) provider_count: usize,
    /// `None` until a live-check has run in this process; a restart or a
    /// proxy update/delete clears it.
    pub(super) last_check: Option<ProxyLastCheck>,
}

#[derive(Debug, Deserialize)]
pub(in crate::admin) struct BulkProxyInput {
    pub proxies: Vec<ProxyInput>,
}

#[derive(Debug, Default, Deserialize)]
pub(in crate::admin) struct ProxyOptionsQuery {
    pub q: Option<String>,
    pub cursor: Option<String>,
    pub include_id: Option<String>,
}
