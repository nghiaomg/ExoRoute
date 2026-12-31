use super::{ApiResult, fail, internal_message};
use crate::infra::db::settings_audit::{MAX_SETTINGS_AUDIT_PAGE, list_settings_audit};
use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
};
use serde::Deserialize;
use serde_json::json;

const DEFAULT_AUDIT_PAGE: usize = 50;

#[derive(Deserialize)]
pub(crate) struct SettingsAuditQuery {
    pub(super) limit: Option<usize>,
    pub(super) before: Option<i64>,
}

/// Newest settings changes first. `next_before` is the cursor for the next page,
/// or `null` when this page is not full.
pub(crate) async fn get_settings_audit(
    State(state): State<crate::state::SettingsService>,
    Query(query): Query<SettingsAuditQuery>,
) -> ApiResult {
    let limit = query.limit.unwrap_or(DEFAULT_AUDIT_PAGE);
    if !(1..=MAX_SETTINGS_AUDIT_PAGE).contains(&limit) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "settings audit limit must be between 1 and 100",
        ));
    }
    if query.before.is_some_and(|before| before < 1) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "settings audit cursor is invalid",
        ));
    }
    let entries = list_settings_audit(&state.admin.db, query.before, limit)
        .await
        .map_err(internal_message)?;
    let next_before = if entries.len() == limit {
        entries.last().map(|entry| entry.sequence)
    } else {
        None
    };
    Ok(Json(
        json!({ "entries": entries, "next_before": next_before }),
    ))
}
