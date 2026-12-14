use super::*;
use reqwest::header::HeaderValue;

pub(crate) static TOGETHER_ADAPTER: TogetherAdapter = TogetherAdapter;
pub(crate) struct TogetherAdapter;

impl ProviderAdapter for TogetherAdapter {
    fn adapter_id(&self) -> &'static str {
        TOGETHER_ADAPTER_ID
    }
}

impl EndpointAdapter for TogetherAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::ChatCompletions {
            return Err("Together AI requires Chat Completions".to_owned());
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

impl DiscoveryAdapter for TogetherAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

// ---------------------------------------------------------------------------
// 12. Fireworks AI Adapter
// ---------------------------------------------------------------------------

impl ProbeAdapter for TogetherAdapter {}

impl EventStreamAdapter for TogetherAdapter {}

impl OAuthAdapter for TogetherAdapter {}

impl UsageAdapter for TogetherAdapter {}

impl ApiKeyAuthAssistAdapter for TogetherAdapter {}

impl CredentialPolicyAdapter for TogetherAdapter {}

impl BodyAdapter for TogetherAdapter {}

impl RequestAuthAdapter for TogetherAdapter {}
