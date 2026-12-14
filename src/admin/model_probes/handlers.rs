use super::*;
use crate::admin::workspace::{ProxyEgressError, resolve_provider_proxy_egress};
#[cfg(test)]
use crate::protocol::Protocol;
use crate::protocol::UpstreamProtocol;
use crate::provider_adapters::keys::ProviderApiKeyCursor;

use super::execute::*;
use super::target::*;
use super::types::{MAX_PARALLEL_MODEL_TESTS, ModelTestResult, SavedModelTestConfig};
pub(crate) async fn test_models(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Json(input): Json<Value>,
) -> ApiResult {
    let entries = input
        .get("models")
        .and_then(Value::as_array)
        .ok_or_else(|| fail(StatusCode::BAD_REQUEST, "models must be an array"))?;
    if entries.is_empty() {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "select at least one model to test",
        ));
    }
    if entries.len() > MAX_MODEL_TEST_ITEMS {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            format!("a single test request can include at most {MAX_MODEL_TEST_ITEMS} models"),
        ));
    }

    // Keep response order aligned with the submitted selections while bounding
    // concurrent upstream inference calls to avoid accidental provider bursts.
    let results = futures_util::stream::iter(entries.iter().cloned())
        .map(|entry| {
            let state = state.clone();
            let gates = gates.clone();
            async move { test_one_model(&state, &gates, &entry).await }
        })
        .buffered(MAX_PARALLEL_MODEL_TESTS)
        .collect::<Vec<_>>()
        .await;
    Ok(Json(
        json!({"results":results.iter().map(ModelTestResult::json).collect::<Vec<_>>()}),
    ))
}

pub(crate) fn parse_model_test_protocol(value: &str) -> Result<UpstreamProtocol, String> {
    value.parse::<UpstreamProtocol>()
}

pub(crate) fn probe_protocol(
    adapter_id: &str,
    model: &str,
    preferred: UpstreamProtocol,
) -> UpstreamProtocol {
    provider_adapters::model_upstream_protocol(adapter_id, model).unwrap_or(preferred)
}

pub(super) fn model_test_outcome_result(
    provider_id: String,
    model: String,
    started: std::time::Instant,
    outcome: provider_adapters::AdapterModelTestOutcome,
) -> ModelTestResult {
    ModelTestResult {
        provider_id,
        model,
        test_passed: outcome.test_passed(),
        status: outcome.status,
        latency_ms: started.elapsed().as_millis().min(u64::MAX as u128) as u64,
        message: outcome.message,
        provider_response_body: outcome.provider_response_body,
    }
}

pub(super) fn model_test_database_error(
    provider_id: String,
    model: String,
    error: impl std::fmt::Display,
) -> ModelTestResult {
    tracing::error!(%error, "could not load model test configuration");
    ModelTestResult {
        provider_id,
        model,
        test_passed: false,
        status: Some(StatusCode::INTERNAL_SERVER_ERROR.as_u16()),
        latency_ms: 0,
        message: "Could not load model test configuration".to_owned(),
        provider_response_body: None,
    }
}

#[cfg(test)]
pub(crate) fn model_test_endpoint_url(
    base_url: &str,
    protocol: Protocol,
) -> Result<reqwest::Url, String> {
    provider_adapters::adapter(provider_adapters::GENERIC_ADAPTER_ID)
        .expect("generic adapter is registered")
        .endpoint(base_url, protocol, None)
}

#[cfg(test)]
pub(crate) fn model_probe_body(model: &str, protocol: Protocol) -> Value {
    provider_adapters::model_probe_body(model, protocol)
}
