//! Bounded per-key usage export handlers.
use super::super::internal;
use super::super::key_portal::{api_key_is_expired, export_rows_after, usage_csv};
use super::api_key_json;
use crate::infra::{
    db::stores::ApiKeyStore, storage::StorageError, telemetry::api_key_statistics_snapshot,
};
use axum::{
    Json,
    body::Body,
    extract::{Path, Query, State},
    http::StatusCode,
    http::{HeaderValue, header},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Debug, Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum ExportFormat {
    #[default]
    Csv,
    Json,
}

#[derive(Debug, Clone, Copy, Default, Deserialize)]
pub(crate) enum ExportRange {
    #[serde(rename = "24h")]
    TwentyFourHours,
    #[serde(rename = "7d")]
    #[default]
    SevenDays,
    #[serde(rename = "30d")]
    ThirtyDays,
}

impl ExportRange {
    fn parts(self) -> (&'static str, i64) {
        match self {
            Self::TwentyFourHours => ("1d", 24 * 60),
            Self::SevenDays => ("7d", 7 * 24 * 60),
            Self::ThirtyDays => ("30d", 30 * 24 * 60),
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::TwentyFourHours => "24h",
            Self::SevenDays => "7d",
            Self::ThirtyDays => "30d",
        }
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct ExportQuery {
    pub(super) format: ExportFormat,
    #[serde(default)]
    pub(super) range: ExportRange,
    /// Opaque continuation from a truncated page's `next_cursor`.
    #[serde(default)]
    pub(super) cursor: Option<String>,
}

/// Shared export builder used by admin and key-portal handlers. Caller has
/// already authenticated; this function never trusts a client-supplied id.
pub(crate) async fn build_usage_export(
    state: &crate::state::AdminRuntime,
    telemetry: &crate::infra::telemetry::Telemetry,
    key_id: &str,
    query: &ExportQuery,
) -> Result<Response, (StatusCode, Json<Value>)> {
    let record = state
        .db
        .read({
            let key_id = key_id.to_owned();
            move |transaction| {
                transaction
                    .api_key_record(&key_id)?
                    .ok_or(StorageError::NotFound)
            }
        })
        .await
        .map_err(internal)?;
    if api_key_is_expired(&record) {
        return Err((
            StatusCode::FORBIDDEN,
            Json(json!({"error":"API key expired"})),
        ));
    }
    let request_count = record.integer("request_count").map_err(internal)?;
    let spent = crate::infra::db::api_keys::api_key_spent_cost(&state.db, telemetry, key_id).await;
    let key = api_key_json(&record, request_count, spent).map_err(internal)?;
    let (range, minutes) = query.range.parts();
    let snapshot = api_key_statistics_snapshot(&state.db, key_id, range, minutes, telemetry)
        .await
        .map_err(internal)?;
    let requests = export_rows_after(state, key_id, query.cursor.as_deref())
        .await
        .map_err(internal)?;
    let (requests, truncated, next_cursor) =
        (requests.rows, requests.truncated, requests.next_cursor);
    let prefix = key_id.chars().take(8).collect::<String>();
    let filename = format!(
        "exoroute-usage-{prefix}-{}.{}",
        query.range.label(),
        query.format.label()
    );

    match query.format {
        ExportFormat::Csv => {
            let mut response = Response::new(Body::from(usage_csv(&requests)));
            response.headers_mut().insert(
                header::CONTENT_TYPE,
                HeaderValue::from_static("text/csv; charset=utf-8"),
            );
            if let Ok(value) =
                HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
            {
                response
                    .headers_mut()
                    .insert(header::CONTENT_DISPOSITION, value);
            }
            attach_export_status(&mut response, truncated, next_cursor.as_deref());
            Ok(response)
        }
        ExportFormat::Json => {
            let mut response = Response::new(Body::from(
                json!({"key":key,"range":query.range.label(),"summary":snapshot,"requests":requests,"truncated":truncated,"next_cursor":next_cursor}).to_string(),
            ));
            response.headers_mut().insert(
                header::CONTENT_TYPE,
                HeaderValue::from_static("application/json"),
            );
            if let Ok(value) =
                HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
            {
                response
                    .headers_mut()
                    .insert(header::CONTENT_DISPOSITION, value);
            }
            attach_export_status(&mut response, truncated, next_cursor.as_deref());
            Ok(response)
        }
    }
}

fn attach_export_status(response: &mut Response, truncated: bool, next_cursor: Option<&str>) {
    if truncated {
        response.headers_mut().insert(
            "x-exoroute-export-truncated",
            HeaderValue::from_static("true"),
        );
        if let Some(cursor) = next_cursor
            && let Ok(value) = HeaderValue::from_str(cursor)
        {
            response
                .headers_mut()
                .insert("x-exoroute-export-cursor", value);
        }
    }
}

impl ExportFormat {
    fn label(&self) -> &'static str {
        match self {
            Self::Csv => "csv",
            Self::Json => "json",
        }
    }
}

pub(crate) async fn export_api_key_usage(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    Path(id): Path<String>,
    Query(query): Query<ExportQuery>,
) -> Response {
    match build_usage_export(&state, &telemetry, &id, &query).await {
        Ok(response) => response,
        Err((status, body)) => (status, body).into_response(),
    }
}
