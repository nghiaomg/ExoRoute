use super::*;
use reqwest::header::HeaderValue;

pub(crate) static FIREWORKS_ADAPTER: FireworksAdapter = FireworksAdapter;
pub(crate) struct FireworksAdapter;

impl ProviderAdapter for FireworksAdapter {
    fn adapter_id(&self) -> &'static str {
        FIREWORKS_ADAPTER_ID
    }
}

impl EndpointAdapter for FireworksAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::ChatCompletions {
            return Err("Fireworks AI requires Chat Completions".to_owned());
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

impl DiscoveryAdapter for FireworksAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

impl ProbeAdapter for FireworksAdapter {}

impl EventStreamAdapter for FireworksAdapter {}

impl OAuthAdapter for FireworksAdapter {}

impl UsageAdapter for FireworksAdapter {}

impl ApiKeyAuthAssistAdapter for FireworksAdapter {}

impl CredentialPolicyAdapter for FireworksAdapter {}

impl BodyAdapter for FireworksAdapter {}

impl RequestAuthAdapter for FireworksAdapter {}
