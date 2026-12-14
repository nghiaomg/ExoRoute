use super::*;
use reqwest::header::HeaderValue;

pub(crate) static CEREBRAS_ADAPTER: CerebrasAdapter = CerebrasAdapter;
pub(crate) struct CerebrasAdapter;

impl ProviderAdapter for CerebrasAdapter {
    fn adapter_id(&self) -> &'static str {
        CEREBRAS_ADAPTER_ID
    }
}

impl EndpointAdapter for CerebrasAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::ChatCompletions {
            return Err("Cerebras Cloud requires Chat Completions".to_owned());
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

impl DiscoveryAdapter for CerebrasAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

// ---------------------------------------------------------------------------
// 10. Alibaba DashScope (Qwen) Adapter
// ---------------------------------------------------------------------------

impl ProbeAdapter for CerebrasAdapter {}

impl EventStreamAdapter for CerebrasAdapter {}

impl OAuthAdapter for CerebrasAdapter {}

impl UsageAdapter for CerebrasAdapter {}

impl ApiKeyAuthAssistAdapter for CerebrasAdapter {}

impl CredentialPolicyAdapter for CerebrasAdapter {}

impl BodyAdapter for CerebrasAdapter {}

impl RequestAuthAdapter for CerebrasAdapter {}
