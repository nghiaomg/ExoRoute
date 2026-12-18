use super::*;
use crate::admin::errors::fail_with_code;
use crate::infra::storage::{Field, Record, StorageError};
use crate::security::api_key_scope::ApiKeyScope;

const DEFAULT_API_KEY_PAGE_SIZE: usize = 50;
const MAX_API_KEY_PAGE_SIZE: usize = 50;
const MAX_API_KEY_SEARCH_BYTES: usize = 256;
const MAX_API_KEY_SEARCH_SCAN: usize = 100_000;
/// Distinct error code for a search that exhausted its scan budget. The
/// database is not busy; retrying the same term will fail the same way, so
/// the client must narrow the query instead of backing off.
pub(crate) const API_KEY_SEARCH_SCAN_CODE: &str = "api_key_search_scan_exceeded";
const API_KEY_INDEX_PREFIX: &str = "created/";
const API_KEY_TOKEN_INDEX_PREFIX: &str = "token/";

#[derive(Debug, Deserialize)]
pub(crate) struct ApiKeyPageQuery {
    pub(super) cursor: Option<String>,
    pub(super) limit: Option<usize>,
    pub(super) q: Option<String>,
    // Metrics window for the list fields, capped at the retained history
    // (30d). The dashboard passes the selected range so the table, KPI and
    // CSV all describe the same window instead of a hidden fixed 30 days.
    pub(super) range: Option<String>,
}

fn api_key_range_window(range: Option<&str>) -> Option<(&'static str, i64)> {
    match range.unwrap_or("30d") {
        "1d" => Some(("1d", 24 * 60)),
        "7d" => Some(("7d", 7 * 24 * 60)),
        "30d" => Some(("30d", 30 * 24 * 60)),
        _ => None,
    }
}

#[derive(Debug)]
pub(crate) struct ApiKeyCursor {
    pub(super) created_at: String,
    pub(super) id: String,
}

pub(crate) async fn list_api_keys(
    State(state): State<crate::state::AdminRuntime>,
    State(_telemetry): State<crate::infra::telemetry::Telemetry>,
    Query(query): Query<ApiKeyPageQuery>,
) -> ApiResult {
    let limit = query.limit.unwrap_or(DEFAULT_API_KEY_PAGE_SIZE);
    if !(1..=MAX_API_KEY_PAGE_SIZE).contains(&limit) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "API key page size must be between 1 and 50",
        ));
    }
    let cursor = query
        .cursor
        .as_deref()
        .map(decode_api_key_cursor)
        .transpose()?;
    let search = query
        .q
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty());
    if search
        .as_ref()
        .is_some_and(|value| value.len() > MAX_API_KEY_SEARCH_BYTES)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "API key search query is too long",
        ));
    }
    let (range_label, window_minutes) =
        api_key_range_window(query.range.as_deref()).ok_or_else(|| {
            fail(
                StatusCode::BAD_REQUEST,
                "API key range must be 1d, 7d, or 30d.",
            )
        })?;
    let (rows, next_cursor) =
        match query_api_key_page(&state.db, search.as_deref(), cursor.as_ref(), limit).await {
            Ok(page) => page,
            Err(StorageError::Invalid(message)) if message == API_KEY_SEARCH_SCAN_CODE => {
                return Err(fail_with_code(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    API_KEY_SEARCH_SCAN_CODE,
                    "The search matched too many API keys to scan. Narrow the search query.",
                ));
            }
            Err(error) => return Err(internal(error)),
        };
    // One bounded reverse-index pass computes all page metrics in O(history)
    // rather than scanning full history once per API key. The window follows
    // the requested range; `range` in the response tells the client exactly
    // what the embedded metrics describe.
    let key_ids = rows
        .iter()
        .map(|row| row.text("id").map(str::to_owned).map_err(internal))
        .collect::<Result<Vec<_>, _>>()?;
    let metrics =
        crate::infra::telemetry::api_key_history_metrics(&state.db, &key_ids, window_minutes)
            .await
            .map_err(internal)?;
    let mut keys = Vec::with_capacity(rows.len());
    let mut metrics_truncated = false;
    for row in rows {
        let id = row.text("id").map_err(internal)?;
        let request_count = row.integer("request_count").map_err(internal)?;
        let summary = metrics.get(id).copied().unwrap_or_default();
        metrics_truncated |= summary.truncated;
        let mut key = api_key_json(&row, request_count, summary.reported_cost_micro_usd())
            .map_err(internal)?;
        if let Some(fields) = key.as_object_mut() {
            fields.insert("failed_requests".to_owned(), json!(summary.failures));
            fields.insert("success_requests".to_owned(), json!(summary.successes));
            // No requests in the window means "no data", not a 0% success
            // rate: null lets the UI distinguish unused from all-failed.
            fields.insert(
                "success_rate".to_owned(),
                json!(if summary.requests == 0 {
                    Value::Null
                } else {
                    json!(summary.successes as f64 * 100.0 / summary.requests as f64)
                }),
            );
            fields.insert("input_tokens".to_owned(), json!(summary.input_tokens));
            fields.insert("output_tokens".to_owned(), json!(summary.output_tokens));
            fields.insert("cached_tokens".to_owned(), json!(summary.cached_tokens));
            fields.insert("cache_read_tokens".to_owned(), json!(summary.cached_tokens));
            fields.insert(
                "cache_write_tokens".to_owned(),
                json!(summary.cache_write_tokens),
            );
            fields.insert(
                "avg_latency_ms".to_owned(),
                json!(if summary.requests == 0 {
                    0.0
                } else {
                    summary.latency_ms as f64 / summary.requests as f64
                }),
            );
        }
        keys.push(key);
    }
    Ok(Json(
        json!({"api_keys":keys,"next_cursor":next_cursor,"range":range_label,"metrics_truncated":metrics_truncated}),
    ))
}

/// Serializes one stored key for the dashboard. A corrupt scope is reported
/// as `scope_valid: false` with null lists so the admin can still see and
/// repair the key, while the gateway keeps rejecting its requests.
pub(crate) fn api_key_json(
    record: &Record,
    request_count: i64,
    spent_cost_micro_usd: u64,
) -> Result<Value, StorageError> {
    let scope = ApiKeyScope::from_record(record);
    let (
        allowed_provider_ids,
        allowed_models,
        scope_restricted,
        scope_provider_restricted,
        scope_model_restricted,
    ) = match &scope {
        Ok(scope) => (
            json!(scope.allowed_provider_ids()),
            json!(scope.stored_model_rules()),
            !scope.is_unrestricted(),
            !scope.allowed_provider_ids().is_empty(),
            !scope.stored_model_rules().is_empty(),
        ),
        // An unreadable scope is reported as restricted: the gateway rejects
        // every request from that key until an operator repairs it.
        Err(_) => (Value::Null, Value::Null, true, true, true),
    };
    Ok(json!({
        "id": record.text("id")?,
        "name": record.text("name")?,
        "enabled": record.boolean("enabled")?,
        "created_at": record.text("created_at")?,
        "last_used_at": record.optional_text("last_used_at")?,
        "request_count": request_count,
        "max_cost_micro_usd": record.optional_integer("max_cost_micro_usd")?.and_then(|value| u64::try_from(value).ok()),
        "spent_cost_micro_usd": spent_cost_micro_usd,
        "expires_at": record.optional_text("expires_at")?,
        "allowed_provider_ids": allowed_provider_ids,
        "allowed_models": allowed_models,
        "scope_restricted": scope_restricted,
        "scope_provider_restricted": scope_provider_restricted,
        "scope_model_restricted": scope_model_restricted,
        "scope_valid": scope.is_ok()
    }))
}

pub(crate) fn api_key_request_count(record: &Record, generation: i64) -> Result<i64, StorageError> {
    match record.field("request_count_generation") {
        Some(Field::I64(value)) if *value == generation => record.integer("request_count"),
        Some(Field::I64(_)) | None => Ok(0),
        _ => Err(StorageError::Invalid(
            "API key usage generation is malformed".to_owned(),
        )),
    }
}

/// Canonicalizes a submitted scope and rejects provider references that do not
/// exist, so a saved scope is always enforceable.
pub(crate) async fn validated_scope(
    db: &crate::infra::storage::Database,
    provider_ids: &[String],
    model_rules: &[String],
) -> Result<ApiKeyScope, (StatusCode, Json<Value>)> {
    let scope = ApiKeyScope::from_entries(provider_ids, model_rules).map_err(|message| {
        fail(
            StatusCode::BAD_REQUEST,
            format!("API key access scope is invalid: {message}"),
        )
    })?;
    if scope.allowed_provider_ids().is_empty() {
        return Ok(scope);
    }
    let requested = scope.allowed_provider_ids().to_vec();
    let missing = db
        .read(move |transaction| {
            let mut missing = Vec::new();
            for provider_id in &requested {
                if transaction.provider_record(provider_id)?.is_none() {
                    missing.push(provider_id.clone());
                }
            }
            Ok(missing)
        })
        .await
        .map_err(internal)?;
    if let Some(provider_id) = missing.first() {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            format!("provider '{provider_id}' does not exist"),
        ));
    }
    Ok(scope)
}

pub(crate) fn api_key_index_key(created_at: &str, id: &str) -> Result<String, StorageError> {
    let key = format!(
        "{API_KEY_INDEX_PREFIX}{}{}/{}",
        reverse_lexical_component(created_at),
        reverse_lexical_component(id),
        id
    );
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}

pub(crate) fn api_key_token_index_key(token_hash: &[u8]) -> String {
    format!("{API_KEY_TOKEN_INDEX_PREFIX}{}", hex(token_hash))
}

fn reverse_lexical_component(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len().saturating_mul(2).saturating_add(2));
    for byte in value.bytes() {
        use std::fmt::Write as _;
        let _ = write!(encoded, "{:02x}", 255_u8.saturating_sub(byte));
    }
    encoded.push_str("ff");
    encoded
}

pub(crate) async fn query_api_key_page(
    db: &crate::infra::storage::Database,
    search: Option<&str>,
    cursor: Option<&ApiKeyCursor>,
    limit: usize,
) -> Result<(Vec<Record>, Option<String>), StorageError> {
    let after = cursor
        .map(|cursor| api_key_index_key(&cursor.created_at, &cursor.id))
        .transpose()?;
    let search = search.map(str::to_lowercase);
    db.read(move |transaction| {
        let generation = transaction
            .meta_counter("statistics_generation")?
            .unwrap_or(0);
        let mut rows = Vec::with_capacity(limit.saturating_add(1));
        let mut next_key = after;
        let mut scanned = 0usize;
        let mut exhausted = false;
        while rows.len() <= limit && !exhausted {
            let remaining_scan = MAX_API_KEY_SEARCH_SCAN.saturating_sub(scanned);
            if remaining_scan == 0 {
                return Err(StorageError::Invalid(API_KEY_SEARCH_SCAN_CODE.to_owned()));
            }
            let page_limit = remaining_scan.min(256);
            let page = transaction.api_key_created_index_after(
                API_KEY_INDEX_PREFIX,
                next_key.as_deref(),
                page_limit,
            )?;
            if page.is_empty() {
                break;
            }
            let page_len = page.len();
            for (index_key, id) in page {
                next_key = Some(index_key);
                scanned += 1;
                let mut record = transaction.api_key_record(&id)?.ok_or_else(|| {
                    StorageError::Invalid(
                        "API key order index points to a missing record".to_owned(),
                    )
                })?;
                let name = record.text("name")?;
                // Single search contract (name, id, allowed models), matching
                // the dashboard's client-side filter so results do not depend
                // on which layer happens to run.
                let model_rules = ApiKeyScope::from_record(&record)
                    .ok()
                    .map(|scope| scope.stored_model_rules().join(" "))
                    .unwrap_or_default();
                if search.as_ref().is_some_and(|term| {
                    !name.to_lowercase().contains(term)
                        && !id.to_lowercase().contains(term)
                        && !model_rules.to_lowercase().contains(term)
                }) {
                    continue;
                }
                let request_count = match record.field("request_count_generation") {
                    Some(Field::I64(value)) if *value == generation => {
                        record.integer("request_count")?
                    }
                    Some(Field::I64(_)) | None => 0,
                    _ => {
                        return Err(StorageError::Invalid(
                            "API key usage generation is malformed".to_owned(),
                        ));
                    }
                };
                record.insert("request_count", Field::I64(request_count));
                rows.push(record);
                if rows.len() > limit {
                    break;
                }
            }
            if page_len < page_limit {
                exhausted = true;
            }
            if scanned >= MAX_API_KEY_SEARCH_SCAN && rows.len() <= limit {
                // Search remains bounded even when the requested substring is rare.
                return Err(StorageError::Invalid(API_KEY_SEARCH_SCAN_CODE.to_owned()));
            }
        }
        let has_more = rows.len() > limit;
        rows.truncate(limit);
        let next_cursor = if has_more {
            rows.last()
                .map(|row| {
                    Ok::<String, StorageError>(encode_api_key_cursor(
                        row.text("created_at")?,
                        row.text("id")?,
                    ))
                })
                .transpose()?
        } else {
            None
        };
        Ok((rows, next_cursor))
    })
    .await
}

pub(crate) fn encode_api_key_cursor(created_at: &str, id: &str) -> String {
    let mut payload = Vec::with_capacity(2 + created_at.len() + id.len());
    payload.extend_from_slice(&(created_at.len() as u16).to_be_bytes());
    payload.extend_from_slice(created_at.as_bytes());
    payload.extend_from_slice(id.as_bytes());
    URL_SAFE_NO_PAD.encode(payload)
}

pub(crate) fn decode_api_key_cursor(
    cursor: &str,
) -> Result<ApiKeyCursor, (StatusCode, Json<Value>)> {
    if cursor.len() > 2048 {
        return Err(fail(StatusCode::BAD_REQUEST, "API key cursor is invalid"));
    }
    let decoded = URL_SAFE_NO_PAD
        .decode(cursor)
        .map_err(|_| fail(StatusCode::BAD_REQUEST, "API key cursor is invalid"))?;
    if decoded.len() < 4 {
        return Err(fail(StatusCode::BAD_REQUEST, "API key cursor is invalid"));
    }
    let timestamp_length = usize::from(u16::from_be_bytes([decoded[0], decoded[1]]));
    let timestamp_end = 2_usize.saturating_add(timestamp_length);
    if timestamp_length == 0 || timestamp_length > 64 || timestamp_end >= decoded.len() {
        return Err(fail(StatusCode::BAD_REQUEST, "API key cursor is invalid"));
    }
    let created_at = std::str::from_utf8(&decoded[2..timestamp_end])
        .map_err(|_| fail(StatusCode::BAD_REQUEST, "API key cursor is invalid"))?
        .to_owned();
    let id = std::str::from_utf8(&decoded[timestamp_end..])
        .map_err(|_| fail(StatusCode::BAD_REQUEST, "API key cursor is invalid"))?
        .to_owned();
    if id.is_empty() || id.len() > 256 {
        return Err(fail(StatusCode::BAD_REQUEST, "API key cursor is invalid"));
    }
    Ok(ApiKeyCursor { created_at, id })
}

#[derive(Deserialize)]
pub(crate) struct ApiKeyInput {
    pub(super) name: String,
    pub(super) allowed_provider_ids: Option<Vec<String>>,
    pub(super) allowed_models: Option<Vec<String>>,
    pub(super) max_cost_micro_usd: Option<u64>,
    pub(super) expires_at: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct ApiKeyUpdateInput {
    pub(super) name: Option<String>,
    pub(super) enabled: Option<bool>,
    pub(super) allowed_provider_ids: Option<Vec<String>>,
    pub(super) allowed_models: Option<Vec<String>>,
    pub(super) max_cost_micro_usd: Option<Option<u64>>,
    pub(super) expires_at: Option<Option<String>>,
}

pub(super) fn validated_api_key_name(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    if name.is_empty() {
        return Err("key name is required".to_owned());
    }
    if name.len() > 256 {
        return Err("key name is too long".to_owned());
    }
    if name.chars().any(char::is_control) {
        return Err("key name must not contain control characters".to_owned());
    }
    Ok(name.to_owned())
}
