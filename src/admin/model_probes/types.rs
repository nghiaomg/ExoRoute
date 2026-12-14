use super::*;
use crate::admin::workspace::{ProxyEgressError, resolve_provider_proxy_egress};
#[cfg(test)]
use crate::protocol::Protocol;
use crate::protocol::UpstreamProtocol;
use crate::provider_adapters::keys::ProviderApiKeyCursor;

pub(crate) const MAX_MODEL_TEST_ITEMS: usize = 32;
pub(super) const MAX_PARALLEL_MODEL_TESTS: usize = 8;

#[derive(Clone, Copy)]
pub(super) struct SavedModelTestConfig<'a> {
    pub(super) adapter_id: &'a str,
    pub(super) base_url: &'a str,
    pub(super) provider_id: &'a str,
    pub(super) model: &'a str,
    pub(super) auth_type: &'a str,
    pub(super) auth_header: Option<&'a str>,
    pub(super) custom_headers: &'a std::collections::BTreeMap<String, String>,
    pub(super) protocol: UpstreamProtocol,
    /// The provider's bound proxy endpoints: index 0 is the selected endpoint
    /// and the rest are connect-error fallbacks. Empty when the provider has
    /// no proxy binding; a bound-but-unusable proxy fails the probe instead
    /// of probing over a direct connection.
    pub(super) proxy_endpoints: &'a [egress::ProxyEgress],
}

/// Resolves the upstream protocol a model probe must use.
///
/// Adapters that route per model serve each saved model on exactly one
/// endpoint, so probing with the provider's preferred protocol would hit the
/// wrong path and the upstream would reject the probe with an HTTP 400
/// "Model does not support this protocol". Prefer the saved per-model
/// override, then the adapter's model-to-protocol mapping, and only fall
/// back to the provider's preferred protocol when the adapter does not own
/// a per-model mapping.

#[derive(Clone, Debug)]
pub(super) struct ModelTestResult {
    pub(super) provider_id: String,
    pub(super) model: String,
    pub(super) test_passed: bool,
    pub(super) status: Option<u16>,
    pub(super) latency_ms: u64,
    pub(super) message: String,
    pub(super) provider_response_body: Option<String>,
}

impl ModelTestResult {
    pub(super) fn json(&self) -> Value {
        json!({
            "provider_id": self.provider_id,
            "model": self.model,
            "test_passed": self.test_passed,
            "status": self.status,
            "latency_ms": self.latency_ms,
            "message": self.message,
            "provider_response_body": self.provider_response_body,
        })
    }

    pub(super) fn invalid(provider_id: String, model: String, message: impl Into<String>) -> Self {
        Self {
            provider_id,
            model,
            test_passed: false,
            status: Some(StatusCode::BAD_REQUEST.as_u16()),
            latency_ms: 0,
            message: message.into(),
            provider_response_body: None,
        }
    }
}
