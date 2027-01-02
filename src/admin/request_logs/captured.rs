//! Reading and removing one captured request.

use super::*;
use crate::infra::db::request_captures::{self, RETENTION_SECONDS};
use crate::security::{SecretContext, decrypt_secret};
use axum::extract::Path;

pub(crate) async fn get_capture(
    State(state): State<crate::state::AdminRuntime>,
    Path(id): Path<String>,
) -> ApiResult {
    let now = crate::support::clock::unix_seconds();
    let Some(capture) = request_captures::load(&state.db, &id, now)
        .await
        .map_err(internal)?
    else {
        return Err(fail(StatusCode::NOT_FOUND, "no captured content"));
    };
    let Some(key) = state.config.master_key else {
        return Err(fail(
            StatusCode::CONFLICT,
            "Set EXOROUTE_MASTER_KEY to read captured content.",
        ));
    };
    let open = |field: &'static str, value: &[u8]| {
        let context = SecretContext::new("request_captures", &id, field);
        decrypt_secret(Some(&key), &context, Some(value))
            .map(Option::unwrap_or_default)
            .map_err(internal_message)
    };
    Ok(Json(json!({
        "protocol": capture.protocol,
        "request": open("request", &capture.request)?,
        "response": open("response", &capture.response)?,
        "request_truncated": capture.request_truncated,
        "response_truncated": capture.response_truncated,
        "created_at": capture.created_at,
        "expires_at": capture.created_at + RETENTION_SECONDS,
    })))
}

pub(crate) async fn delete_capture(
    State(state): State<crate::state::AdminRuntime>,
    Path(id): Path<String>,
) -> ApiResult {
    let deleted = request_captures::delete(&state.db, &id)
        .await
        .map_err(internal)?;
    Ok(Json(json!({"deleted": deleted})))
}
