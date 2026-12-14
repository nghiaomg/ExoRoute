use super::*;
use reqwest::header::HeaderValue;

pub(crate) static MISTRAL_ADAPTER: MistralAdapter = MistralAdapter;
pub(crate) struct MistralAdapter;

impl ProviderAdapter for MistralAdapter {
    fn adapter_id(&self) -> &'static str {
        MISTRAL_ADAPTER_ID
    }
}

impl EndpointAdapter for MistralAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::ChatCompletions {
            return Err("Mistral AI requires Chat Completions".to_owned());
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

impl DiscoveryAdapter for MistralAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

// ---------------------------------------------------------------------------
// 7. Perplexity AI Adapter
// ---------------------------------------------------------------------------

impl ProbeAdapter for MistralAdapter {}

impl EventStreamAdapter for MistralAdapter {}

impl OAuthAdapter for MistralAdapter {}

impl UsageAdapter for MistralAdapter {}

impl ApiKeyAuthAssistAdapter for MistralAdapter {}

impl CredentialPolicyAdapter for MistralAdapter {}

impl BodyAdapter for MistralAdapter {}

impl RequestAuthAdapter for MistralAdapter {}
