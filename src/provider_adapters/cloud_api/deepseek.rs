use super::*;
use reqwest::header::HeaderValue;

pub(crate) static DEEPSEEK_ADAPTER: DeepSeekAdapter = DeepSeekAdapter;
pub(crate) struct DeepSeekAdapter;

impl ProviderAdapter for DeepSeekAdapter {
    fn adapter_id(&self) -> &'static str {
        DEEPSEEK_ADAPTER_ID
    }
}

impl EndpointAdapter for DeepSeekAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::ChatCompletions {
            return Err("DeepSeek requires Chat Completions".to_owned());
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

impl DiscoveryAdapter for DeepSeekAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

// ---------------------------------------------------------------------------
// 5. xAI Grok Adapter
// ---------------------------------------------------------------------------

impl ProbeAdapter for DeepSeekAdapter {}

impl EventStreamAdapter for DeepSeekAdapter {}

impl OAuthAdapter for DeepSeekAdapter {}

impl UsageAdapter for DeepSeekAdapter {}

impl ApiKeyAuthAssistAdapter for DeepSeekAdapter {}

impl CredentialPolicyAdapter for DeepSeekAdapter {}

impl BodyAdapter for DeepSeekAdapter {}

impl RequestAuthAdapter for DeepSeekAdapter {}
