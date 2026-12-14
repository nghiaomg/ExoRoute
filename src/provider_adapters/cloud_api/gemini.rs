use super::*;
use reqwest::header::HeaderValue;

pub(crate) static GEMINI_ADAPTER: GeminiAdapter = GeminiAdapter;
pub(crate) struct GeminiAdapter;

impl ProviderAdapter for GeminiAdapter {
    fn adapter_id(&self) -> &'static str {
        GEMINI_ADAPTER_ID
    }
}

impl EndpointAdapter for GeminiAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::ChatCompletions {
            return Err(
                "Google Gemini OpenAI-compatible mode requires Chat Completions".to_owned(),
            );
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

impl DiscoveryAdapter for GeminiAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

// ---------------------------------------------------------------------------
// 4. DeepSeek Platform Adapter
// ---------------------------------------------------------------------------

impl ProbeAdapter for GeminiAdapter {}

impl EventStreamAdapter for GeminiAdapter {}

impl OAuthAdapter for GeminiAdapter {}

impl UsageAdapter for GeminiAdapter {}

impl ApiKeyAuthAssistAdapter for GeminiAdapter {}

impl CredentialPolicyAdapter for GeminiAdapter {}

impl BodyAdapter for GeminiAdapter {}

impl RequestAuthAdapter for GeminiAdapter {}
