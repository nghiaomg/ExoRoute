//! Request-log administration: paginated history, live SSE stream,
//! deletion, and cursor handling for the requests page.

use super::*;

pub(crate) async fn delete_request_logs(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    request: axum::http::Request<axum::body::Body>,
) -> ApiResult {
    let step_up_context = request
        .extensions()
        .get::<crate::state::AdminRequestContext>()
        .cloned();
    super::super::sessions::require_step_up(
        &state,
        request.headers(),
        step_up_context.as_ref(),
        crate::state::AdminStepUpScope::RequestLogDeletion,
    )
    .await?;
    let deleted = telemetry
        .clear_request_history()
        .await
        .map_err(internal_message)?;
    // `clear_request_history` also resets usage windows, provider usage
    // meters, and statistics (see telemetry::maintenance). The response
    // names that full scope so clients do not understate the deletion.
    Ok(Json(json!({
        "deleted_count": deleted,
        "scope": ["request_logs", "usage", "provider_usage_meters", "statistics"],
    })))
}
