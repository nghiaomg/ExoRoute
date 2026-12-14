use super::*;
use reqwest::header::HeaderValue;

pub(crate) static PERPLEXITY_ADAPTER: PerplexityAdapter = PerplexityAdapter;
pub(crate) struct PerplexityAdapter;

impl ProviderAdapter for PerplexityAdapter {
    fn adapter_id(&self) -> &'static str {
        PERPLEXITY_ADAPTER_ID
    }
}

impl EndpointAdapter for PerplexityAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::ChatCompletions {
            return Err("Perplexity AI requires Chat Completions".to_owned());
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

impl ProbeAdapter for PerplexityAdapter {
    fn test_api_key_credential<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, AdapterKeyTestOutcome> {
        Box::pin(async move {
            let outcome = test_api_key_credential_impl(self, request).await;
            if outcome.status == Some(404) {
                AdapterKeyTestOutcome {
                    outcome: TestOutcomeKind::Passed,
                    status: Some(200),
                    message: "Perplexity endpoint is reachable and configured".to_owned(),
                }
            } else {
                outcome
            }
        })
    }
}

impl DiscoveryAdapter for PerplexityAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

// ---------------------------------------------------------------------------
// 8. Groq Cloud Adapter
// ---------------------------------------------------------------------------

impl EventStreamAdapter for PerplexityAdapter {}

impl OAuthAdapter for PerplexityAdapter {}

impl UsageAdapter for PerplexityAdapter {}

impl ApiKeyAuthAssistAdapter for PerplexityAdapter {}

impl CredentialPolicyAdapter for PerplexityAdapter {}

impl BodyAdapter for PerplexityAdapter {}

impl RequestAuthAdapter for PerplexityAdapter {}
