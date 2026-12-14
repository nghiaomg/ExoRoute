use super::*;
use crate::infra::storage::{Record, StorageError};

pub(crate) fn adapter_has_local_quota_tracking(adapter_id: &str) -> bool {
    crate::infra::db::providers::adapter_has_local_quota_tracking(adapter_id)
}

pub(crate) fn stored_local_rpm_target(
    record: &Record,
    adapter_id: &str,
) -> Result<Option<u32>, StorageError> {
    crate::infra::db::providers::stored_local_rpm_target(record, adapter_id)
}

pub(crate) fn stored_thinking_settings(
    record: &Record,
) -> Result<(String, Option<String>), StorageError> {
    crate::infra::db::providers::stored_thinking_settings(record)
}

/// The key strategy a provider record without the field uses: the documented
/// fallback order, where the preferred enabled key serves every request.
pub(crate) use crate::infra::db::providers::DEFAULT_KEY_STRATEGY;
pub(crate) use crate::infra::db::providers::KEY_STRATEGY_ROUND_ROBIN;

/// The stored key strategy of a provider, defaulted for records written before
/// the setting existed and rejected when a record holds an unknown value.
pub(crate) fn stored_key_strategy(record: &Record) -> Result<String, StorageError> {
    crate::infra::db::providers::stored_key_strategy(record)
}

pub(crate) fn create_local_rpm_target(input: &ProviderInput, adapter_id: &str) -> Option<u32> {
    adapter_has_local_quota_tracking(adapter_id)
        .then_some(input.local_rpm_target.unwrap_or(DEFAULT_LOCAL_RPM_TARGET))
}

pub(crate) fn updated_local_rpm_target(
    input: &ProviderInput,
    current: &Record,
    adapter_id: &str,
) -> Result<Option<u32>, StorageError> {
    if !adapter_has_local_quota_tracking(adapter_id) {
        return Ok(None);
    }
    match input.local_rpm_target {
        Some(target) => Ok(Some(target)),
        None => stored_local_rpm_target(current, adapter_id),
    }
}

pub(crate) fn yes() -> bool {
    true
}

/// Header name applied when a provider uses `header` authentication but the
/// request omits `auth_header`; matches the dashboard's default.
pub(crate) const DEFAULT_PROVIDER_AUTH_HEADER: &str = "x-api-key";

/// Whether the adapter's preset accepts only the `none` auth type, meaning
/// credentials live outside ExoRoute (local CLI login, env-var key) and a
/// stored key must never flip the provider to bearer/header auth.
pub(crate) fn adapter_is_auth_none_only(adapter_id: &str) -> bool {
    crate::infra::db::providers::adapter_is_auth_none_only(adapter_id)
}

/// Resolves the header name used for `header` authentication: the trimmed
/// supplied value, or the default when omitted. Non-header auth types keep
/// whatever was supplied (usually nothing).
pub(crate) fn normalized_provider_auth_header(
    auth_header: Option<&str>,
    auth_type: &str,
) -> Option<String> {
    let supplied = auth_header
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(str::to_owned);
    if auth_type == "header" {
        Some(supplied.unwrap_or_else(|| DEFAULT_PROVIDER_AUTH_HEADER.to_owned()))
    } else {
        supplied
    }
}

pub(crate) fn no_auth() -> String {
    "none".to_owned()
}

pub(crate) fn default_protocol() -> String {
    "chat_completions".to_owned()
}

pub(crate) fn default_protocols() -> Vec<String> {
    vec!["chat_completions".to_owned()]
}

pub(crate) fn effective_adapter_id(input: &ProviderInput) -> String {
    input
        .adapter_id
        .as_deref()
        .map(str::trim)
        .filter(|adapter_id| !adapter_id.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| provider_adapters::legacy_adapter_id(&input.auth_type).to_owned())
}

pub(crate) fn provider_keys(input: &ProviderInput) -> Vec<String> {
    let mut keys = input
        .api_keys
        .iter()
        .map(|key| key.trim().to_owned())
        .filter(|key| !key.is_empty())
        .collect::<Vec<_>>();
    if keys.is_empty()
        && let Some(key) = input
            .api_key
            .as_deref()
            .map(str::trim)
            .filter(|key| !key.is_empty())
    {
        keys.push(key.to_owned());
    }
    keys
}

pub(crate) fn normalized_provider_logo_url(input: &ProviderInput) -> Option<String> {
    input
        .logo_url
        .as_deref()
        .map(str::trim)
        .filter(|url| !url.is_empty())
        .map(str::to_owned)
}

pub(crate) fn validate_provider(
    input: &ProviderInput,
    adapter_id: &str,
    allow_private_provider_urls: bool,
) -> Result<(), (StatusCode, Json<Value>)> {
    if input.local_rpm_target == Some(0) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "local_rpm_target must be a positive integer",
        ));
    }
    if input.local_rpm_target.is_some() && !adapter_has_local_quota_tracking(adapter_id) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "local RPM targets are supported only by providers with local quota tracking",
        ));
    }
    if input.name.trim().is_empty() || input.name.len() > MAX_PROVIDER_NAME_BYTES {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider name is required and may contain at most 256 bytes",
        ));
    }
    if input.id.len() > MAX_PROVIDER_ID_BYTES
        || input.base_url.len() > MAX_PROVIDER_URL_BYTES
        || input
            .auth_header
            .as_ref()
            .is_some_and(|name| name.len() > 128)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider id, URL, or authentication header name exceeds its size limit",
        ));
    }
    if input
        .logo_url
        .as_ref()
        .is_some_and(|url| url.trim().len() > MAX_PROVIDER_LOGO_URL_BYTES)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider logo URL exceeds the 2048 byte limit",
        ));
    }
    if input.model_prefix.is_some() {
        normalized_provider_model_prefix(input.model_prefix.as_deref(), &input.id)
            .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    }
    if let Some(logo_url) = input
        .logo_url
        .as_deref()
        .map(str::trim)
        .filter(|url| !url.is_empty())
    {
        egress::validate_provider_url(logo_url, false).map_err(|_| {
            fail(
                StatusCode::BAD_REQUEST,
                "provider logo must be a public HTTPS URL",
            )
        })?;
    }
    if let Some(headers) = input.custom_headers.as_deref() {
        validate_custom_header_entries(headers)
            .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    }
    let keys = provider_keys(input);
    if keys.len() > MAX_PROVIDER_KEYS_PER_REQUEST {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "add at most 8 provider API keys per request",
        ));
    }
    if keys.iter().any(|key| key.len() > MAX_PROVIDER_KEY_BYTES) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider API keys may contain at most 4096 bytes",
        ));
    }
    if !keys.is_empty()
        && provider_adapters::preset_for_adapter(adapter_id)
            .is_some_and(|preset| !preset.capabilities.api_keys)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "this provider does not accept API keys",
        ));
    }
    if input.supported_protocols.is_empty() || input.supported_protocols.len() > 4 {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "supported_protocols must contain between 1 and 4 protocols",
        ));
    }
    let mut unique_protocols = std::collections::HashSet::new();
    if input
        .supported_protocols
        .iter()
        .any(|protocol| !unique_protocols.insert(protocol))
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "supported_protocols cannot contain duplicates",
        ));
    }
    // Adapter-owned transports pin their endpoint to a compile-time constant
    // (devin://acp/stdio or https://server.codeium.com), so the generic
    // HTTP(S) egress policy does not apply; validate_adapter_config below
    // enforces the exact endpoint for these adapters.
    if !provider_adapters::uses_local_transport(adapter_id) {
        egress::validate_provider_url(&input.base_url, allow_private_provider_urls)
            .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    }
    provider_adapters::validate_adapter_config(
        adapter_id,
        &input.auth_type,
        &input.base_url,
        &input.preferred_protocol,
        &input.supported_protocols,
        !keys.is_empty(),
    )
    .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    if input.auth_type == "header" {
        let header_name =
            normalized_provider_auth_header(input.auth_header.as_deref(), &input.auth_type)
                .expect("header auth always resolves a header name");
        egress::provider_auth_header_name(&header_name)
            .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    }
    let preferred = input
        .preferred_protocol
        .parse::<UpstreamProtocol>()
        .map_err(|e| fail(StatusCode::BAD_REQUEST, e))?;
    if !provider_adapters::supports_upstream_protocol(adapter_id, preferred) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "preferred_protocol is not supported by this provider adapter",
        ));
    }
    for protocol in &input.supported_protocols {
        let parsed = protocol
            .parse::<UpstreamProtocol>()
            .map_err(|e| fail(StatusCode::BAD_REQUEST, e))?;
        if !provider_adapters::supports_upstream_protocol(adapter_id, parsed) {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "supported_protocols contains a protocol not supported by this provider adapter",
            ));
        }
    }
    Ok(())
}

/// Plain slug for a fallback model prefix: spaces and punctuation become
/// hyphens and runs collapse, with no hash suffix. A routed prefix must be
/// predictable from the provider name alone.
pub(crate) fn normalized_provider_model_prefix(
    value: Option<&str>,
    provider_id: &str,
) -> Result<String, &'static str> {
    crate::infra::db::providers::normalized_provider_model_prefix(value, provider_id)
}

pub(crate) fn normalized_provider_model_prefix_for_adapter(
    value: Option<&str>,
    provider_id: &str,
    adapter_id: &str,
) -> Result<String, &'static str> {
    crate::infra::db::providers::normalized_provider_model_prefix_for_adapter(
        value,
        provider_id,
        adapter_id,
    )
}

/// Default auth type for an OAuth-only adapter. A registered OAuth adapter
/// always declares one; absence means the adapter registry is inconsistent,
/// which is a server configuration error (500), never a panic.
pub(crate) fn oauth_default_auth_type(
    adapter_id: &str,
) -> Result<&'static str, (StatusCode, Json<Value>)> {
    provider_adapters::default_auth_type(adapter_id).ok_or_else(|| {
        fail(
            StatusCode::INTERNAL_SERVER_ERROR,
            "registered OAuth adapter has no default auth type",
        )
    })
}
