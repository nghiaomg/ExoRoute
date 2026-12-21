use super::*;

pub(crate) static SUBQ_ADAPTER: SubqAdapter = SubqAdapter;
pub(crate) struct SubqAdapter;

impl ProviderAdapter for SubqAdapter {
    fn adapter_id(&self) -> &'static str {
        SUBQ_ADAPTER_ID
    }
}

impl EndpointAdapter for SubqAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::ChatCompletions {
            return Err("SubQ requires Chat Completions".to_owned());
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

impl DiscoveryAdapter for SubqAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

impl ProbeAdapter for SubqAdapter {}

impl EventStreamAdapter for SubqAdapter {}

impl OAuthAdapter for SubqAdapter {}

impl UsageAdapter for SubqAdapter {}

impl ApiKeyAuthAssistAdapter for SubqAdapter {}

impl CredentialPolicyAdapter for SubqAdapter {}

impl BodyAdapter for SubqAdapter {}

impl RequestAuthAdapter for SubqAdapter {}
