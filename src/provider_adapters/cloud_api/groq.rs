use super::*;
use reqwest::header::HeaderValue;

pub(crate) static GROQ_ADAPTER: GroqAdapter = GroqAdapter;
pub(crate) struct GroqAdapter;

impl ProviderAdapter for GroqAdapter {
    fn adapter_id(&self) -> &'static str {
        GROQ_ADAPTER_ID
    }
}

impl EndpointAdapter for GroqAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::ChatCompletions {
            return Err("Groq Cloud requires Chat Completions".to_owned());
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

impl DiscoveryAdapter for GroqAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

// ---------------------------------------------------------------------------
// 9. Cerebras Cloud Adapter
// ---------------------------------------------------------------------------

impl ProbeAdapter for GroqAdapter {}

impl EventStreamAdapter for GroqAdapter {}

impl OAuthAdapter for GroqAdapter {}

impl UsageAdapter for GroqAdapter {}

impl ApiKeyAuthAssistAdapter for GroqAdapter {}

impl CredentialPolicyAdapter for GroqAdapter {}

impl BodyAdapter for GroqAdapter {}

impl RequestAuthAdapter for GroqAdapter {}
