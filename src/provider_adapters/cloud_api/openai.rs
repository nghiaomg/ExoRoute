use super::*;

pub(crate) static OPENAI_ADAPTER: OpenAiAdapter = OpenAiAdapter;
pub(crate) struct OpenAiAdapter;

impl ProviderAdapter for OpenAiAdapter {
    fn adapter_id(&self) -> &'static str {
        OPENAI_ADAPTER_ID
    }
}

impl EndpointAdapter for OpenAiAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        let suffix = match protocol {
            Protocol::ChatCompletions => "chat/completions",
            Protocol::Responses => "responses",
            Protocol::Messages => {
                return Err("OpenAI does not support the Anthropic Messages protocol".to_owned());
            }
            Protocol::GoogleGenerateContent => {
                return Err(
                    "OpenAI does not support the Gemini generateContent protocol".to_owned(),
                );
            }
        };
        cloud_api_endpoint(base_url, suffix)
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
            &["chat_completions", "responses"],
        )
    }
}

impl DiscoveryAdapter for OpenAiAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

// ---------------------------------------------------------------------------
// 2. Anthropic Direct API Adapter
// ---------------------------------------------------------------------------

impl ProbeAdapter for OpenAiAdapter {}

impl EventStreamAdapter for OpenAiAdapter {}

impl OAuthAdapter for OpenAiAdapter {}

impl UsageAdapter for OpenAiAdapter {}

impl ApiKeyAuthAssistAdapter for OpenAiAdapter {}

impl CredentialPolicyAdapter for OpenAiAdapter {}

impl BodyAdapter for OpenAiAdapter {}

impl RequestAuthAdapter for OpenAiAdapter {}
