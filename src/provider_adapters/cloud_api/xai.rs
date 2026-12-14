use super::*;
use reqwest::header::HeaderValue;

pub(crate) static XAI_ADAPTER: XAiAdapter = XAiAdapter;
pub(crate) struct XAiAdapter;

impl ProviderAdapter for XAiAdapter {
    fn adapter_id(&self) -> &'static str {
        XAI_ADAPTER_ID
    }
}

impl EndpointAdapter for XAiAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::ChatCompletions {
            return Err("xAI Grok requires Chat Completions".to_owned());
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

impl DiscoveryAdapter for XAiAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

// ---------------------------------------------------------------------------
// 6. Mistral AI Adapter
// ---------------------------------------------------------------------------

impl ProbeAdapter for XAiAdapter {}

impl EventStreamAdapter for XAiAdapter {}

impl OAuthAdapter for XAiAdapter {}

impl UsageAdapter for XAiAdapter {}

impl ApiKeyAuthAssistAdapter for XAiAdapter {}

impl CredentialPolicyAdapter for XAiAdapter {}

impl BodyAdapter for XAiAdapter {}

impl RequestAuthAdapter for XAiAdapter {}
