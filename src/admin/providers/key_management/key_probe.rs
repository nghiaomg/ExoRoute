//! Pre-save API key test. Probes one credential against the upstream without
//! creating a provider or storing the key.

use super::super::super::{ApiResult, fail};
use super::super::probes;
use super::super::validation::normalized_provider_auth_header;
use crate::provider_adapters;
use crate::security::egress;
use axum::{Json, extract::State, http::StatusCode};
use serde::Deserialize;
use serde_json::json;
use std::collections::BTreeMap;

const MAX_PROBE_API_KEY_BYTES: usize = 4096;
const MAX_PROBE_ADAPTER_ID_BYTES: usize = 128;

#[derive(Deserialize)]
pub(crate) struct ProviderKeyProbeInput {
    adapter_id: String,
    base_url: String,
    auth_type: String,
    #[serde(default)]
    auth_header: Option<String>,
    preferred_protocol: String,
    api_key: String,
}

pub(crate) async fn test_provider_key(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Json(input): Json<ProviderKeyProbeInput>,
) -> ApiResult {
    let adapter_id = input.adapter_id.trim();
    if adapter_id.is_empty() || adapter_id.len() > MAX_PROBE_ADAPTER_ID_BYTES {
        return Err(fail(StatusCode::BAD_REQUEST, "adapter_id is required"));
    }
    if provider_adapters::adapter(adapter_id).is_none() {
        return Err(fail(StatusCode::BAD_REQUEST, "unknown provider adapter"));
    }
    let api_key = input.api_key.trim();
    if api_key.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "API key must not be empty"));
    }
    if api_key.len() > MAX_PROBE_API_KEY_BYTES {
        return Err(fail(StatusCode::BAD_REQUEST, "API key is too long"));
    }
    if !provider_adapters::uses_local_transport(adapter_id) {
        egress::validate_provider_url(&input.base_url, state.config.allow_private_provider_urls)
            .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    }
    provider_adapters::validate_adapter_config(
        adapter_id,
        &input.auth_type,
        &input.base_url,
        &input.preferred_protocol,
        std::slice::from_ref(&input.preferred_protocol),
        true,
    )
    .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    let auth_header =
        normalized_provider_auth_header(input.auth_header.as_deref(), &input.auth_type);
    let custom_headers = BTreeMap::new();
    let result = probes::test_provider_credential(
        adapter_id,
        provider_adapters::AdapterApiKeyRequest {
            services: &provider_adapters::AdapterServices::from_slices(&state, &gates),
            base_url: &input.base_url,
            auth_type: &input.auth_type,
            auth_header: auth_header.as_deref(),
            custom_headers: &custom_headers,
            preferred_protocol: &input.preferred_protocol,
            credential: api_key,
        },
    )
    .await;
    Ok(Json(json!({
        "test_passed": result.test_passed,
        "test_state": result.test_state,
        "status": result.status,
        "message": result.message,
        "warning": result.warning,
    })))
}
