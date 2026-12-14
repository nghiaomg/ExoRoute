use super::*;
use crate::admin::workspace::{ProxyEgressError, resolve_provider_proxy_egress};
use crate::infra::db::stores::ProviderModelStore;
use crate::infra::db::stores::ProviderReadStore;
use crate::infra::db::stores::ProviderStore;
#[cfg(test)]
use crate::protocol::Protocol;
use crate::protocol::UpstreamProtocol;
use crate::provider_adapters::keys::ProviderApiKeyCursor;

use super::handlers::{model_test_database_error, parse_model_test_protocol, probe_protocol};
use super::types::{MAX_PARALLEL_MODEL_TESTS, ModelTestResult, SavedModelTestConfig};
pub(super) fn parse_probe_target(entry: &Value) -> Result<(String, String), ModelTestResult> {
    let provider_id = entry
        .get("provider_id")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
        .to_owned();
    let model = entry
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
        .to_owned();
    if provider_id.is_empty() || model.is_empty() {
        return Err(ModelTestResult::invalid(
            provider_id,
            model,
            "provider_id and model must be non-empty strings",
        ));
    }
    if provider_id.len() > 256 || model.len() > 512 {
        return Err(ModelTestResult::invalid(
            provider_id,
            model,
            "provider_id or model is too long",
        ));
    }
    Ok((provider_id, model))
}

pub(super) async fn acquire_probe_permit(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    provider_id: String,
    model: String,
) -> Result<tokio::sync::OwnedSemaphorePermit, ModelTestResult> {
    state
        .admin_provider_probe_in_flight
        .clone()
        .try_acquire_owned()
        .map_err(|_| ModelTestResult {
            provider_id,
            model,
            test_passed: false,
            status: Some(StatusCode::SERVICE_UNAVAILABLE.as_u16()),
            latency_ms: 0,
            message: "Provider probe capacity is busy; retry shortly".to_owned(),
            provider_response_body: None,
        })
}

/// Loads the provider record and confirms the model is saved for it. The
/// `is_saved` flag comes from the provider-model secondary index so a probe
/// cannot be pointed at an arbitrary upstream model name.
pub(super) async fn load_probe_target(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    provider_id: &str,
    model: &str,
) -> Result<(Option<crate::infra::storage::Record>, bool), ModelTestResult> {
    let lookup_provider_id = provider_id.to_owned();
    let lookup_model = model.to_owned();
    state
        .db
        .read(move |transaction| {
            let provider = transaction.provider_record(&lookup_provider_id)?;
            let is_saved = if provider.is_some() {
                transaction
                    .provider_model_by_name(&lookup_provider_id, &lookup_model)?
                    .is_some_and(|stored_model| stored_model == lookup_model)
            } else {
                false
            };
            Ok((provider, is_saved))
        })
        .await
        .map_err(|error| model_test_database_error(provider_id.to_owned(), model.to_owned(), error))
}

pub(super) struct ProbeConnectionConfig {
    pub(super) adapter_id: String,
    pub(super) base_url: String,
    pub(super) auth_type: String,
    pub(super) auth_header: Option<String>,
    pub(super) custom_headers: std::collections::BTreeMap<String, String>,
    pub(super) protocol: UpstreamProtocol,
    pub(super) proxy_endpoints: Vec<egress::ProxyEgress>,
}

pub(super) async fn probe_connection_config(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    provider: &crate::infra::storage::Record,
    provider_id: &str,
    model: &str,
) -> Result<ProbeConnectionConfig, ModelTestResult> {
    let db_error = |error: crate::infra::storage::StorageError| {
        model_test_database_error(provider_id.to_owned(), model.to_owned(), error)
    };
    let base_url = provider.text("base_url").map_err(db_error)?.to_owned();
    let adapter_id = provider.text("adapter_id").map_err(db_error)?.to_owned();
    // Auth-none-only transports ignore stored auth headers; normalize stale
    // records so the probe takes the credential-less path.
    let auth_type = if super::providers::validation::adapter_is_auth_none_only(&adapter_id) {
        "none".to_owned()
    } else {
        provider.text("auth_type").map_err(db_error)?.to_owned()
    };
    let auth_header = provider
        .optional_text("auth_header")
        .map_err(db_error)?
        .map(str::to_owned);
    let custom_headers =
        crate::admin::providers::stored_custom_headers(provider, state.config.master_key.as_ref())
            .map_err(|error| {
                model_test_database_error(provider_id.to_owned(), model.to_owned(), error)
            })?;
    let protocol_name = provider
        .text("preferred_protocol")
        .map_err(db_error)?
        .to_owned();
    let protocol = parse_model_test_protocol(&protocol_name).map_err(|_| ModelTestResult {
        provider_id: provider_id.to_owned(),
        model: model.to_owned(),
        test_passed: false,
        status: Some(StatusCode::BAD_REQUEST.as_u16()),
        latency_ms: 0,
        message: format!("Provider has unsupported preferred protocol '{protocol_name}'"),
        provider_response_body: None,
    })?;
    let protocol = probe_protocol(&adapter_id, model, protocol);
    // A provider bound to a proxy must be probed through it exactly like the
    // gateway routes its requests; a disabled or empty proxy fails the probe
    // instead of probing over a direct connection.
    let proxy_endpoints = match resolve_provider_proxy_egress(state, gates, provider_id).await {
        Ok(resolved) => resolved
            .map(|resolved| resolved.endpoints)
            .unwrap_or_default(),
        Err(ProxyEgressError::Database(error)) => {
            return Err(model_test_database_error(
                provider_id.to_owned(),
                model.to_owned(),
                error,
            ));
        }
        Err(error) => {
            return Err(ModelTestResult {
                provider_id: provider_id.to_owned(),
                model: model.to_owned(),
                test_passed: false,
                status: Some(StatusCode::BAD_GATEWAY.as_u16()),
                latency_ms: 0,
                message: error.message(provider_id),
                provider_response_body: None,
            });
        }
    };
    Ok(ProbeConnectionConfig {
        adapter_id,
        base_url,
        auth_type,
        auth_header,
        custom_headers,
        protocol,
        proxy_endpoints,
    })
}
