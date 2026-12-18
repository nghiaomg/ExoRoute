use super::{ApiResult, GatewayResourceLimitsInput, fail, internal_message};
use crate::config::GatewayResourceLimits;
use axum::{Json, extract::State, http::StatusCode};
use serde_json::{Value, json};

fn gateway_resource_limits_values(limits: GatewayResourceLimits) -> Value {
    json!({
        "gateway_body_limit_mib": limits.gateway_body_limit_bytes / (1024 * 1024),
        "gateway_body_processing_concurrency": limits.gateway_body_processing_concurrency,
        "sse_frame_limit_kib": limits.sse_frame_limit_bytes / 1024,
        "sse_buffer_limit_kib": limits.sse_buffer_limit_bytes / 1024,
        "provider_max_concurrency": limits.provider_max_concurrency,
        "stream_continuity_enabled": limits.stream_continuity_enabled,
        "stream_continuity_max_concurrency": limits.stream_continuity_max_concurrency,
    })
}

fn gateway_resource_limits_response(
    active: GatewayResourceLimits,
    saved: GatewayResourceLimits,
) -> Value {
    json!({
        "active": gateway_resource_limits_values(active),
        "saved": gateway_resource_limits_values(saved),
        "restart_required": active != saved,
    })
}

pub(crate) async fn get_gateway_resource_limits(
    State(state): State<crate::state::SettingsService>,
) -> ApiResult {
    let _update_guard = state
        .runtime
        .gateway_resource_limits_update_lock
        .lock()
        .await;
    let saved = crate::infra::db::load_gateway_resource_limits(&state.admin.db)
        .await
        .map_err(internal_message)?;
    Ok(Json(gateway_resource_limits_response(
        state.runtime.gateway_resource_limits(),
        saved,
    )))
}

/// Whether a limits change removes a concurrency cap (transition into any
/// unlimited dimension). Keeping an already-unlimited dimension does not
/// demand another proof.
fn introduces_unlimited(next: GatewayResourceLimits, saved: GatewayResourceLimits) -> bool {
    (next.provider_max_concurrency == 0 && saved.provider_max_concurrency != 0)
        || (next.gateway_body_processing_concurrency == 0
            && saved.gateway_body_processing_concurrency != 0)
        || (next.sse_frame_limit_bytes == 0 && saved.sse_frame_limit_bytes != 0)
        || (next.sse_buffer_limit_bytes == 0 && saved.sse_buffer_limit_bytes != 0)
}

pub(crate) async fn update_gateway_resource_limits(
    State(state): State<crate::state::SettingsService>,
    request: axum::http::Request<axum::body::Body>,
) -> ApiResult {
    let step_up_context = request
        .extensions()
        .get::<crate::state::AdminRequestContext>()
        .cloned();
    let headers = request.headers().clone();
    let input: GatewayResourceLimitsInput =
        match axum::body::to_bytes(request.into_body(), 64 * 1024)
            .await
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        {
            Some(value) => value,
            None => {
                return Err(fail(
                    StatusCode::BAD_REQUEST,
                    "gateway resource limits payload is invalid",
                ));
            }
        };
    let update_guard = state
        .runtime
        .gateway_resource_limits_update_lock
        .clone()
        .lock_owned()
        .await;
    let saved = crate::infra::db::load_gateway_resource_limits(&state.admin.db)
        .await
        .map_err(internal_message)?;
    let (limits, expected_saved, confirm_unlimited_provider_concurrency) = input
        .into_limits(
            saved.stream_continuity_enabled,
            saved.stream_continuity_max_concurrency,
        )
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    if expected_saved.is_some_and(|expected| expected != saved) {
        return Err(fail(
            StatusCode::CONFLICT,
            "Gateway resource limits changed in another session. Reload the latest values before saving.",
        ));
    }
    if limits.provider_max_concurrency == GatewayResourceLimits::UNLIMITED_PROVIDER_MAX_CONCURRENCY
        && saved.provider_max_concurrency
            != GatewayResourceLimits::UNLIMITED_PROVIDER_MAX_CONCURRENCY
        && !confirm_unlimited_provider_concurrency
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "Confirm unlimited per-provider concurrency before saving.",
        ));
    }
    if introduces_unlimited(limits, saved) {
        super::super::sessions::require_step_up(
            &state.admin,
            &headers,
            step_up_context.as_ref(),
            crate::state::AdminStepUpScope::ResourceLimits,
        )
        .await?;
    }
    state
        .spawn_gateway_resource_limits_update(limits, update_guard)
        .await
        .map_err(|error| {
            internal_message(crate::infra::storage::StorageError::Task(error.to_string()))
        })?
        .map_err(internal_message)?;
    Ok(Json(gateway_resource_limits_response(
        state.runtime.gateway_resource_limits(),
        limits,
    )))
}
