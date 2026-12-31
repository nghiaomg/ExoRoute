use super::*;

pub(super) struct GenericProviderAdapter;

pub(super) static GENERIC_ADAPTER: GenericProviderAdapter = GenericProviderAdapter;

impl ProviderAdapter for GenericProviderAdapter {
    fn adapter_id(&self) -> &'static str {
        GENERIC_ADAPTER_ID
    }
}

impl EndpointAdapter for GenericProviderAdapter {
    fn endpoint(
        &self,
        base_url: &str,
        protocol: Protocol,
        _adapter_base_url_override: Option<&str>,
    ) -> Result<reqwest::Url, String> {
        let mut url = reqwest::Url::parse(base_url)
            .map_err(|error| format!("invalid provider URL: {error}"))?;
        let suffix = match protocol {
            Protocol::ChatCompletions => "chat/completions",
            Protocol::Responses => "responses",
            Protocol::Messages => "messages",
            Protocol::GoogleGenerateContent => {
                return Err(
                    "generic providers do not serve the Gemini generateContent protocol".to_owned(),
                );
            }
        };
        let current = url.path().trim_end_matches('/');
        let full = if current.ends_with(suffix) {
            current.to_owned()
        } else if current.ends_with("/v1") {
            format!("{current}/{suffix}")
        } else {
            format!("{current}/v1/{suffix}")
        };
        url.set_path(&full);
        Ok(url)
    }
}

impl DiscoveryAdapter for GenericProviderAdapter {
    fn discover_api_key_models<'a>(
        &'a self,
        request: AdapterApiKeyRequest<'a>,
    ) -> AdapterFuture<'a, Result<ModelDiscoveryResult, String>> {
        Box::pin(discover_generic_api_key_models(self, request))
    }
}

impl ProbeAdapter for GenericProviderAdapter {}

impl EventStreamAdapter for GenericProviderAdapter {}

impl OAuthAdapter for GenericProviderAdapter {}

impl UsageAdapter for GenericProviderAdapter {}

impl ApiKeyAuthAssistAdapter for GenericProviderAdapter {}

impl CredentialPolicyAdapter for GenericProviderAdapter {}

impl BodyAdapter for GenericProviderAdapter {}

impl RequestAuthAdapter for GenericProviderAdapter {}
