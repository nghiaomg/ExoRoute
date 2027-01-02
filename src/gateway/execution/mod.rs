use super::model_alias::apply_combo_routing;
use super::request_preparation::{
    GatewayRequestPreparation, GatewayRequestPreparationError, Target,
};

/// Preparation plus pluggable combo ordering. The stored strategy is read
/// once per request; storage failures are logged and leave the already-valid
/// priority order untouched rather than failing a routable request.
pub(super) async fn prepare_gateway_request(
    preparation: GatewayRequestPreparation,
) -> Result<PreparedGatewayRequest, GatewayRequestPreparationError> {
    let state = preparation.state.clone();
    let mut prepared = crate::gateway::prepare_gateway_request(preparation).await?;
    let alias = prepared.route_alias.clone();
    let request_id = prepared.request_id.clone();
    let key_id = prepared.request_api_key_id.clone();
    // Strategy and weights come from the same flattened route read that
    // produced the targets, so duplicate combo names cannot cross-apply.
    let quota = if prepared.combo_strategy == "highest_quota" {
        let provider_ids: Vec<String> = prepared
            .targets
            .iter()
            .map(|target| target.provider_id.clone())
            .collect();
        state
            .gates
            .providers
            .quota_summaries(&provider_ids, crate::support::clock::unix_seconds())
            .await
    } else {
        std::collections::HashMap::new()
    };
    if let Err(error) = apply_combo_routing(
        &state,
        &prepared.combo_strategy.clone(),
        &prepared.combo_weights.clone(),
        &mut prepared.targets,
        &request_id,
        &quota,
    ) {
        tracing::warn!(%error, route = %alias, "could not apply combo routing strategy");
    }
    if let Some(key_id) = key_id {
        state.alert(crate::state::AlertEvent::BudgetThreshold {
            key_id: key_id.clone(),
        });
    }
    Ok(prepared)
}
use super::{
    ApiKeyScope, GatewayExecutionSettings, GatewayRequestLog, GatewayResourceLimits,
    OperationalSettings, PreparedGatewayRequest, RequestAnalytics, RequestLiveGuard, StreamLog,
    StreamOutcome, StreamTranslationConfig, UpstreamChunkStream, attach_request_live_guard,
    can_fail_over_after_provider_rejection, gateway_database_error, gateway_error_for,
    is_retryable, log_request, preflight_stream, provider_http_error_message,
    read_provider_error_detail, stream_translation_from_chunks,
};
use crate::infra::storage::StorageError;
use crate::protocol::Protocol;
use crate::protocol::UpstreamProtocol;
use crate::protocol::{self};
use crate::provider_adapters::AdapterSseError;
use crate::provider_adapters::{self};
use crate::security::egress;
use crate::state::DynamicSemaphorePermit;
use axum::{
    Json,
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use std::{sync::Arc, time::Instant};

mod classify;
mod credential_rotation;
mod dispatch;
mod errors;
mod log_payload;
mod orchestrator;
mod outcome;
mod provider;
mod respond;
mod send;
mod target_preparation;

use credential_rotation::CredentialRotation;
use errors::TargetLoopFailures;
use log_payload::RequestLogPayload;
use orchestrator::Orchestrator;
use outcome::DispatchOutcome;
use provider::{ProviderUpstreamResult, mark_provider_key_invalid, mark_provider_key_used};
use provider_adapters::keys::ProviderApiKeyCursor;
use target_preparation::AttemptContext;

/// Facade for the gateway execution pipeline. The request lifecycle is
/// intentionally kept here as a small boundary; preparation, credential
/// rotation, dispatch, response decoding, and logging live in dedicated
/// execution stages.
pub(super) async fn handle_request_inner_with_adapter_base_url_override_and_limits(
    state: crate::state::GatewayRuntime,
    headers: HeaderMap,
    body: Arc<Value>,
    client_protocol: Protocol,
    adapter_base_url_override: Option<&str>,
    execution_settings: GatewayExecutionSettings,
    target_rotation_offset: usize,
) -> Response {
    Orchestrator {
        state,
        headers,
        body,
        client_protocol,
        adapter_base_url_override: adapter_base_url_override.map(str::to_owned),
        resource_limits: execution_settings.resource_limits,
        operational_settings: execution_settings.operational_settings,
        api_key_id: execution_settings.api_key_id,
        api_key_scope: execution_settings.api_key_scope,
        analytics: execution_settings.analytics,
        target_rotation_offset,
    }
    .run()
    .await
}
