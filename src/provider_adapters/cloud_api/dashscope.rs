use super::*;
use reqwest::header::HeaderValue;

pub(crate) static DASHSCOPE_ADAPTER: DashScopeAdapter = DashScopeAdapter;
pub(crate) struct DashScopeAdapter;

impl ProviderAdapter for DashScopeAdapter {
    fn adapter_id(&self) -> &'static str {
        DASHSCOPE_ADAPTER_ID
    }
}

impl EndpointAdapter for DashScopeAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::ChatCompletions {
            return Err("Alibaba DashScope requires Chat Completions".to_owned());
        }
        cloud_api_endpoint(base_url, "chat/completions")
    }

    fn model_list_endpoint(&self, base_url: &str) -> Result<reqwest::Url, String> {
        cloud_api_endpoint(base_url, "models")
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
        validate_cloud_api_config(
            preset,
            auth_type,
            preferred_protocol,
            supported_protocols,
            &["chat_completions"],
        )
    }
}

impl DiscoveryAdapter for DashScopeAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

// ---------------------------------------------------------------------------
// 11. Together AI Adapter
// ---------------------------------------------------------------------------

impl ProbeAdapter for DashScopeAdapter {}

impl EventStreamAdapter for DashScopeAdapter {}

impl OAuthAdapter for DashScopeAdapter {}

impl UsageAdapter for DashScopeAdapter {}

impl ApiKeyAuthAssistAdapter for DashScopeAdapter {}

impl CredentialPolicyAdapter for DashScopeAdapter {}

impl BodyAdapter for DashScopeAdapter {}

impl RequestAuthAdapter for DashScopeAdapter {}
