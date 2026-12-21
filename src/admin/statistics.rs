use super::*;
use crate::infra::db::stores::ApiKeyStore;

const DAY_MINUTES: i64 = 24 * 60;
const WEEK_MINUTES: i64 = 7 * DAY_MINUTES;
const MONTH_MINUTES: i64 = 30 * DAY_MINUTES;

#[derive(Debug, Deserialize)]
pub(super) struct StatisticsQuery {
    #[serde(default = "default_range")]
    range: String,
}

fn default_range() -> String {
    "1d".to_owned()
}

fn range_window(range: &str) -> Option<(&'static str, i64)> {
    match range {
        "1d" => Some(("1d", DAY_MINUTES)),
        "7d" => Some(("7d", WEEK_MINUTES)),
        "30d" => Some(("30d", MONTH_MINUTES)),
        _ => None,
    }
}

pub(super) async fn get_statistics(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    Query(query): Query<StatisticsQuery>,
) -> ApiResult {
    let Some((range, minutes)) = range_window(query.range.as_str()) else {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "Statistics range must be 1d, 7d, or 30d.",
        ));
    };
    let snapshot =
        crate::infra::telemetry::statistics_snapshot(&state.db, range, minutes, &telemetry)
            .await
            .map_err(internal)?;
    Ok(Json(snapshot))
}

#[derive(Debug, Deserialize)]
pub(super) struct TrafficQuery {
    range: Option<String>,
    start: Option<i64>,
    end: Option<i64>,
}

pub(super) async fn get_traffic_series(
    State(state): State<crate::state::AdminRuntime>,
    Query(query): Query<TrafficQuery>,
) -> ApiResult {
    use crate::infra::telemetry::traffic::{TrafficWindow, traffic_series};
    let now = crate::infra::telemetry::unix_seconds();
    let endpoints = match (query.range.as_deref(), query.start, query.end) {
        (Some(range), None, None) => match range {
            "1H" => Some(3600),
            "24H" => Some(86_400),
            "7D" => Some(7 * 86_400),
            "30D" => Some(30 * 86_400),
            "90D" => Some(90 * 86_400),
            _ => None,
        }
        .map(|duration| (now.saturating_sub(duration), now)),
        (None, Some(start), Some(end)) => Some((start, end)),
        _ => None,
    };
    let Some(window) = endpoints.and_then(|(start, end)| TrafficWindow::new(start, end, now))
    else {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "Traffic range must be between one minute and 90 days and end no later than now.",
        ));
    };
    let series = state
        .db
        .read(move |txn| traffic_series(txn, window))
        .await
        .map_err(internal)?;
    Ok(Json(serde_json::to_value(series).map_err(internal)?))
}

pub(super) async fn get_api_key_statistics(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    Path(id): Path<String>,
    Query(query): Query<StatisticsQuery>,
) -> ApiResult {
    if id.is_empty()
        || id.len() > 128
        || id
            .bytes()
            .any(|byte| byte == 0 || byte.is_ascii_control() || byte == b'/')
    {
        return Err(fail(StatusCode::BAD_REQUEST, "API key ID is invalid"));
    }
    let Some((range, minutes)) = range_window(query.range.as_str()) else {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "Statistics range must be 1d, 7d, or 30d.",
        ));
    };
    let api_key_id = id.clone();
    let api_key_exists = state
        .db
        .read(move |transaction| transaction.api_key_record(&api_key_id))
        .await
        .map_err(internal)?
        .is_some();
    if !api_key_exists {
        return Err(fail(StatusCode::NOT_FOUND, "API key not found"));
    }
    let snapshot = crate::infra::telemetry::api_key_statistics_snapshot(
        &state.db, &id, range, minutes, &telemetry,
    )
    .await
    .map_err(internal)?;
    Ok(Json(snapshot))
}

/// Bounded page-size cap for the bulk summaries endpoint. The dashboard
/// loads one API-key page (max 50) at a time, so 50 point reads is the
/// whole cost; larger lists are rejected instead of fanning out.
const MAX_BULK_API_KEY_IDS: usize = 50;

#[derive(Debug, Deserialize)]
pub(super) struct ApiKeySummariesQuery {
    #[serde(default = "default_range")]
    range: String,
    #[serde(default)]
    ids: Option<String>,
}

fn valid_bulk_api_key_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && !id
            .bytes()
            .any(|byte| byte == 0 || byte.is_ascii_control() || byte == b'/')
}

pub(super) async fn get_api_key_summaries(
    State(state): State<crate::state::AdminRuntime>,
    Query(query): Query<ApiKeySummariesQuery>,
) -> ApiResult {
    let Some((range, minutes)) = range_window(query.range.as_str()) else {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "Statistics range must be 1d, 7d, or 30d.",
        ));
    };
    let raw = query.ids.as_deref().unwrap_or_default();
    let mut ids: Vec<String> = Vec::new();
    if !raw.trim().is_empty() {
        for part in raw.split(',') {
            let id = part.trim();
            if !valid_bulk_api_key_id(id) {
                return Err(fail(StatusCode::BAD_REQUEST, "API key ID is invalid"));
            }
            if !ids.iter().any(|seen| seen == id) {
                ids.push(id.to_owned());
            }
        }
    }
    if ids.len() > MAX_BULK_API_KEY_IDS {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "Too many API key IDs; request one loaded page at a time.",
        ));
    }
    let snapshot =
        crate::infra::telemetry::api_key_summaries_snapshot(&state.db, &ids, range, minutes)
            .await
            .map_err(internal)?;
    Ok(Json(snapshot))
}
