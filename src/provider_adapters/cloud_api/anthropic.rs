use super::*;
use reqwest::header::HeaderValue;

pub(crate) static ANTHROPIC_ADAPTER: AnthropicAdapter = AnthropicAdapter;
pub(crate) struct AnthropicAdapter;

impl ProviderAdapter for AnthropicAdapter {
    fn adapter_id(&self) -> &'static str {
        ANTHROPIC_ADAPTER_ID
    }
}

impl EndpointAdapter for AnthropicAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        if protocol != Protocol::Messages {
            return Err("Anthropic requires the Messages protocol".to_owned());
        }
        cloud_api_endpoint(base_url, "messages")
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
            &["messages"],
        )
    }
}

impl RequestAuthAdapter for AnthropicAdapter {
    fn apply_request_auth(
        &self,
        mut request: reqwest::RequestBuilder,
        auth_type: &str,
        auth_header: Option<&str>,
        secret: Option<&str>,
        oauth_auth: Option<&OAuthRequestAuth>,
        _session_id: &str,
    ) -> Result<reqwest::RequestBuilder, String> {
        if oauth_auth.is_some() {
            return Err("Anthropic OAuth request authentication is unavailable".to_owned());
        }
        let Some(secret) = secret else {
            return Ok(request);
        };
        match auth_type {
            "none" => {}
            "bearer" => {
                let value = HeaderValue::from_str(secret)
                    .map_err(|_| "Anthropic API key contains invalid header characters")?;
                request = request.header("x-api-key", value);
            }
            "header" => {
                let header_name = auth_header.unwrap_or("x-api-key");
                let name = crate::security::egress::provider_auth_header_name(header_name)?;
                let value = HeaderValue::from_str(secret)
                    .map_err(|_| "Anthropic API key contains invalid header characters")?;
                request = request.header(name, value);
            }
            other => return Err(format!("unsupported Anthropic auth type: {other}")),
        }
        Ok(request)
    }
}

impl DiscoveryAdapter for AnthropicAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

// ---------------------------------------------------------------------------
// 3. Google Gemini (OpenAI mode) Adapter
// ---------------------------------------------------------------------------

impl ProbeAdapter for AnthropicAdapter {}

impl EventStreamAdapter for AnthropicAdapter {}

impl OAuthAdapter for AnthropicAdapter {}

impl UsageAdapter for AnthropicAdapter {}

impl ApiKeyAuthAssistAdapter for AnthropicAdapter {}

impl CredentialPolicyAdapter for AnthropicAdapter {}

impl BodyAdapter for AnthropicAdapter {}
