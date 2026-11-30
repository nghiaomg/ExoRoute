pub(crate) use super::key_portal::{api_key_is_expired, api_key_spent_cost};
use super::key_portal::{api_key_spent_cost_cached, export_rows, parse_rfc3339_epoch, usage_csv};
use super::*;
use crate::infra::{
    storage::{Field, Record, StorageError, Table},
    telemetry::api_key_statistics_snapshot,
};
use crate::security::api_key_scope::ApiKeyScope;

const DEFAULT_API_KEY_PAGE_SIZE: usize = 50;
const MAX_API_KEY_PAGE_SIZE: usize = 50;
const MAX_API_KEY_SEARCH_BYTES: usize = 256;
const MAX_API_KEY_SEARCH_SCAN: usize = 100_000;
const API_KEY_INDEX_PREFIX: &str = "created/";
const API_KEY_TOKEN_INDEX_PREFIX: &str = "token/";

#[derive(Debug, Deserialize)]
pub(super) struct ApiKeyPageQuery {
    cursor: Option<String>,
    limit: Option<usize>,
    q: Option<String>,
}

#[derive(Debug)]
struct ApiKeyCursor {
    created_at: String,
    id: String,
}

pub(super) async fn list_api_keys(
    State(state): State<AppState>,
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
    let (rows, next_cursor) =
        query_api_key_page(&state.db, search.as_deref(), cursor.as_ref(), limit)
            .await
            .map_err(internal)?;
    // One bounded reverse-index pass computes reliability, latency, tokens,
    // and spend for the page; do not run one history scan per key.
    let key_ids = rows
        .iter()
        .map(|row| row.text("id").map(str::to_owned).map_err(internal))
        .collect::<Result<Vec<_>, _>>()?;
    let history =
        crate::infra::telemetry::api_key_history_metrics(&state.db, &key_ids, 30 * 24 * 60)
            .await
            .map_err(internal)?;
    let mut keys = Vec::with_capacity(rows.len());
    for row in rows {
        let id = row.text("id").map_err(internal)?;
        let request_count = row.integer("request_count").map_err(internal)?;
        let metrics = history.get(id).copied().unwrap_or_default();
        let value = api_key_json(&row, request_count, metrics.reported_cost_micro_usd())
            .map_err(internal)?;
        keys.push(value);
    }
    Ok(Json(json!({"api_keys":keys,"next_cursor":next_cursor})))
}

/// Serializes one stored key for the dashboard. A corrupt scope is reported
/// as `scope_valid: false` with null lists so the admin can still see and
/// repair the key, while the gateway keeps rejecting its requests.
fn api_key_json(
    record: &Record,
    request_count: i64,
    spent_cost_micro_usd: u64,
) -> Result<Value, StorageError> {
    let scope = ApiKeyScope::from_record(record);
    let (allowed_provider_ids, allowed_models, scope_restricted) = match &scope {
        Ok(scope) => (
            json!(scope.allowed_provider_ids()),
            json!(scope.stored_model_rules()),
            !scope.is_unrestricted(),
        ),
        // An unreadable scope is reported as restricted: the gateway rejects
        // every request from that key until an operator repairs it.
        Err(_) => (Value::Null, Value::Null, true),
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
        "scope_valid": scope.is_ok()
    }))
}

fn api_key_request_count(record: &Record, generation: i64) -> Result<i64, StorageError> {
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
async fn validated_scope(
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
                if transaction
                    .get::<Record>(Table::Providers, provider_id)?
                    .is_none()
                {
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

pub(super) fn api_key_index_key(created_at: &str, id: &str) -> Result<String, StorageError> {
    let key = format!(
        "{API_KEY_INDEX_PREFIX}{}{}/{}",
        reverse_lexical_component(created_at),
        reverse_lexical_component(id),
        id
    );
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}

pub(super) fn api_key_token_index_key(token_hash: &[u8]) -> String {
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

async fn query_api_key_page(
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
            .get::<i64>(Table::Meta, "statistics_generation")?
            .unwrap_or(0);
        let mut rows = Vec::with_capacity(limit.saturating_add(1));
        let mut next_key = after;
        let mut scanned = 0usize;
        let mut exhausted = false;
        while rows.len() <= limit && !exhausted {
            let remaining_scan = MAX_API_KEY_SEARCH_SCAN.saturating_sub(scanned);
            if remaining_scan == 0 {
                return Err(StorageError::Busy);
            }
            let page_limit = remaining_scan.min(256);
            let page = transaction.scan_prefix_after::<String>(
                Table::ApiKeyIndex,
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
                let mut record =
                    transaction
                        .get::<Record>(Table::ApiKeys, &id)?
                        .ok_or_else(|| {
                            StorageError::Invalid(
                                "API key order index points to a missing record".to_owned(),
                            )
                        })?;
                let name = record.text("name")?;
                if search.as_ref().is_some_and(|term| {
                    !name.to_lowercase().contains(term) && !id.to_lowercase().contains(term)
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
                return Err(StorageError::Busy);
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

fn encode_api_key_cursor(created_at: &str, id: &str) -> String {
    let mut payload = Vec::with_capacity(2 + created_at.len() + id.len());
    payload.extend_from_slice(&(created_at.len() as u16).to_be_bytes());
    payload.extend_from_slice(created_at.as_bytes());
    payload.extend_from_slice(id.as_bytes());
    URL_SAFE_NO_PAD.encode(payload)
}

fn decode_api_key_cursor(cursor: &str) -> Result<ApiKeyCursor, (StatusCode, Json<Value>)> {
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
pub(super) struct ApiKeyInput {
    name: String,
    allowed_provider_ids: Option<Vec<String>>,
    allowed_models: Option<Vec<String>>,
    max_cost_micro_usd: Option<u64>,
    expires_at: Option<String>,
}

#[derive(Deserialize)]
pub(super) struct ApiKeyUpdateInput {
    name: Option<String>,
    enabled: Option<bool>,
    allowed_provider_ids: Option<Vec<String>>,
    allowed_models: Option<Vec<String>>,
    max_cost_micro_usd: Option<Option<u64>>,
    expires_at: Option<Option<String>>,
}

pub(super) async fn create_api_key(
    State(state): State<AppState>,
    Json(input): Json<ApiKeyInput>,
) -> ApiResult {
    if input.name.trim().is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "key name is required"));
    }
    if input.name.len() > 256 {
        return Err(fail(StatusCode::BAD_REQUEST, "key name is too long"));
    }
    if let Some(expires) = input.expires_at.as_deref()
        && parse_rfc3339_epoch(expires).is_none()
    {
        return Err(fail(StatusCode::BAD_REQUEST, "expires_at must be RFC3339"));
    }
    if input
        .max_cost_micro_usd
        .is_some_and(|cap| cap == 0 || cap > i64::MAX as u64)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "max_cost_micro_usd is out of range",
        ));
    }
    let scope = validated_scope(
        &state.db,
        input.allowed_provider_ids.as_deref().unwrap_or_default(),
        input.allowed_models.as_deref().unwrap_or_default(),
    )
    .await?;
    let id = uuid::Uuid::new_v4().to_string();
    let token = format!("exo_{}", uuid::Uuid::new_v4().simple());
    let token_hash = token_hash(&token);
    let created_at = crate::infra::db::utc_timestamp_now().map_err(internal)?;
    let order_key = api_key_index_key(&created_at, &id).map_err(internal)?;
    let token_key = api_key_token_index_key(&token_hash);
    let mut record = Record::new()
        .with("id", Field::Text(id.clone()))
        .with("name", Field::Text(input.name.clone()))
        .with("token_hash", Field::Bytes(token_hash))
        .with("enabled", Field::Bool(true))
        .with("created_at", Field::Text(created_at))
        .with("last_used_at", Field::Null)
        .with("request_count", Field::I64(0))
        .with("request_count_generation", Field::I64(0))
        .with(
            "max_cost_micro_usd",
            input
                .max_cost_micro_usd
                .and_then(|cap| i64::try_from(cap).ok())
                .map(Field::I64)
                .unwrap_or(Field::Null),
        )
        .with(
            "expires_at",
            input
                .expires_at
                .as_deref()
                .map(|value| Field::Text(value.to_owned()))
                .unwrap_or(Field::Null),
        );
    scope.write_to_record(&mut record).map_err(internal)?;
    let stored_id = id.clone();
    let index_id = id.clone();
    state
        .db
        .write(move |transaction| {
            transaction.put_if_absent(Table::ApiKeys, &stored_id, &record)?;
            transaction.put_if_absent(Table::ApiKeyIndex, &order_key, &index_id)?;
            transaction.put_if_absent(Table::ApiKeyTokenIndex, &token_key, &index_id)
        })
        .await
        .map_err(internal)?;
    Ok(Json(json!({
        "id":id,
        "name":input.name,
        "key":token,
        "warning":"Copy this key now. It is shown only once.",
        "allowed_provider_ids":scope.allowed_provider_ids(),
        "allowed_models":scope.stored_model_rules(),
        "max_cost_micro_usd":input.max_cost_micro_usd,
        "spent_cost_micro_usd":0,
        "expires_at":input.expires_at,
        "scope_restricted":!scope.is_unrestricted(),
        "scope_valid":true
    })))
}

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
    #[serde(default)]
    format: ExportFormat,
    #[serde(default)]
    range: ExportRange,
}

/// Shared export builder used by admin and key-portal handlers. Caller has
/// already authenticated; this function never trusts a client-supplied id.
pub(crate) async fn build_usage_export(
    state: &AppState,
    key_id: &str,
    query: &ExportQuery,
) -> Result<Response, (StatusCode, Json<Value>)> {
    let record = state
        .db
        .read({
            let key_id = key_id.to_owned();
            move |transaction| {
                transaction
                    .get::<Record>(Table::ApiKeys, &key_id)?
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
    let spent = api_key_spent_cost(state, key_id).await;
    let key = api_key_json(&record, request_count, spent).map_err(internal)?;
    let (range, minutes) = query.range.parts();
    let snapshot = api_key_statistics_snapshot(&state.db, key_id, range, minutes, &state.telemetry)
        .await
        .map_err(internal)?;
    let requests = export_rows(state, key_id).await.map_err(internal)?;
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
            Ok(response)
        }
        ExportFormat::Json => {
            let mut response = Response::new(Body::from(
                json!({"key":key,"range":query.range.label(),"summary":snapshot,"requests":requests}).to_string(),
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
            Ok(response)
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
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<ExportQuery>,
) -> Response {
    match build_usage_export(&state, &id, &query).await {
        Ok(response) => response,
        Err((status, body)) => (status, body).into_response(),
    }
}

pub(crate) async fn rotate_api_key(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult {
    let token = format!("exo_{}", uuid::Uuid::new_v4().simple());
    let new_hash = token_hash(&token);
    let stored_id = id.clone();
    let result = state
        .db
        .write(move |transaction| {
            let Some(mut record) = transaction.get::<Record>(Table::ApiKeys, &stored_id)? else {
                return Ok(None);
            };
            let old_hash = record.bytes("token_hash")?.to_vec();
            transaction.delete(Table::ApiKeyTokenIndex, &api_key_token_index_key(&old_hash))?;
            transaction.put(
                Table::ApiKeyTokenIndex,
                &api_key_token_index_key(&new_hash),
                &stored_id,
            )?;
            record.insert("token_hash", Field::Bytes(new_hash.clone()));
            transaction.put(Table::ApiKeys, &stored_id, &record)?;
            Ok(Some(record))
        })
        .await
        .map_err(internal)?;
    let Some(record) = result else {
        return Err(fail(StatusCode::NOT_FOUND, "API key not found"));
    };
    let key_id = record.text("id").map_err(internal)?;
    let name = record.text("name").map_err(internal)?;
    let enabled = record.boolean("enabled").map_err(internal)?;
    let scope = ApiKeyScope::from_record(&record);
    let spent = api_key_spent_cost(&state, key_id).await;
    Ok(Json(json!({
        "spent_cost_micro_usd": spent,
        "max_cost_micro_usd": record.optional_integer("max_cost_micro_usd").ok().flatten().and_then(|value| u64::try_from(value).ok()),
        "expires_at": record.optional_text("expires_at").ok().flatten(),
        "id": key_id,
        "name": name,
        "prefix": format!("exo_{}", key_id.chars().take(8).collect::<String>()),
        "token": token,
        "enabled": enabled,
        "key": token,
        "warning": "Copy this key now. It is shown only once.",
        "allowed_provider_ids": scope.as_ref().map(ApiKeyScope::allowed_provider_ids).ok(),
        "allowed_models": scope.as_ref().map(ApiKeyScope::stored_model_rules).ok(),
        "scope_restricted": scope.as_ref().is_ok_and(|scope| !scope.is_unrestricted()),
        "scope_valid": scope.is_ok(),
    })))
}

/// Updates the editable fields of a gateway API key. Scope fields are replaced
/// together: sending one list without the other is rejected so a client can
/// never clear a restriction by omission.
pub(super) async fn update_api_key(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(input): Json<ApiKeyUpdateInput>,
) -> ApiResult {
    if let Some(name) = input.name.as_ref() {
        if name.trim().is_empty() {
            return Err(fail(StatusCode::BAD_REQUEST, "key name is required"));
        }
        if name.len() > 256 {
            return Err(fail(StatusCode::BAD_REQUEST, "key name is too long"));
        }
    }
    if let Some(Some(expires)) = input.expires_at.as_ref()
        && parse_rfc3339_epoch(expires).is_none()
    {
        return Err(fail(StatusCode::BAD_REQUEST, "expires_at must be RFC3339"));
    }
    if input
        .max_cost_micro_usd
        .as_ref()
        .and_then(|cap| *cap)
        .is_some_and(|cap| cap == 0 || cap > i64::MAX as u64)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "max_cost_micro_usd is out of range",
        ));
    }
    let scope = match (&input.allowed_provider_ids, &input.allowed_models) {
        (None, None) => None,
        (Some(providers), Some(models)) => {
            Some(validated_scope(&state.db, providers, models).await?)
        }
        _ => {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "allowed_provider_ids and allowed_models must be provided together",
            ));
        }
    };
    let name = input.name;
    let enabled = input.enabled;
    let max_cost = input.max_cost_micro_usd;
    let expires = input.expires_at;
    let update_id = id.clone();
    let spent_id = id.clone();
    let updated = state
        .db
        .write(move |transaction| {
            let Some(mut record) = transaction.get::<Record>(Table::ApiKeys, &id)? else {
                return Ok(None);
            };
            if let Some(name) = name.as_ref() {
                record.insert("name", Field::Text(name.clone()));
            }
            if let Some(enabled) = enabled {
                record.insert("enabled", Field::Bool(enabled));
            }
            if let Some(scope) = scope.as_ref() {
                scope.write_to_record(&mut record)?;
            }
            if let Some(cap) = max_cost {
                record.insert(
                    "max_cost_micro_usd",
                    cap.and_then(|value| i64::try_from(value).ok())
                        .map(Field::I64)
                        .unwrap_or(Field::Null),
                );
            }
            if let Some(expires) = expires.as_ref() {
                record.insert(
                    "expires_at",
                    expires.clone().map(Field::Text).unwrap_or(Field::Null),
                );
            }
            transaction.put(Table::ApiKeys, &update_id, &record)?;
            let generation = transaction
                .get::<i64>(Table::Meta, "statistics_generation")?
                .unwrap_or(0);
            let request_count = api_key_request_count(&record, generation)?;
            let spent = api_key_spent_cost_cached(&record);
            Ok(Some(api_key_json(&record, request_count, spent)?))
        })
        .await
        .map_err(internal)?;
    match updated {
        Some(updated) => {
            let spent = api_key_spent_cost(&state, &spent_id).await;
            let mut value = updated;
            if let Some(object) = value.as_object_mut() {
                object.insert("spent_cost_micro_usd".to_owned(), json!(spent));
            }
            Ok(Json(value))
        }
        None => Err(fail(StatusCode::NOT_FOUND, "API key not found")),
    }
}

pub(super) async fn delete_api_key(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult {
    let result = state
        .db
        .write(move |transaction| {
            let Some(record) = transaction.get::<Record>(Table::ApiKeys, &id)? else {
                return Ok(false);
            };
            let created_at = record.text("created_at")?.to_owned();
            let hash = record.bytes("token_hash")?.to_vec();
            transaction.delete(Table::ApiKeys, &id)?;
            transaction.delete(Table::ApiKeyIndex, &api_key_index_key(&created_at, &id)?)?;
            transaction.delete(Table::ApiKeyTokenIndex, &api_key_token_index_key(&hash))?;
            // C-6: loop in bounded pages. A single 1,000-row scan left every
            // additional run/event/index row orphaned after a key deletion.
            let prefix = format!("{id}/");
            loop {
                let run_indexes =
                    transaction.scan_prefix::<String>(Table::StreamRunApiKeyIndex, &prefix, 256)?;
                if run_indexes.is_empty() {
                    break;
                }
                for (index, run_id) in run_indexes {
                    if let Some(run) = transaction.get::<Record>(Table::StreamRuns, &run_id)? {
                        crate::infra::db::deduct_stream_retained_bytes(
                            transaction,
                            run.optional_integer("retained_bytes")?.unwrap_or(0),
                        )?;
                    }
                    transaction.delete(Table::StreamRunApiKeyIndex, &index)?;
                    transaction.delete(Table::StreamRuns, &run_id)?;
                    transaction.delete_prefix(Table::StreamEvents, &format!("{run_id}/"))?;
                }
            }
            Ok(true)
        })
        .await
        .map_err(internal)?;
    if !result {
        return Err(fail(StatusCode::NOT_FOUND, "API key not found"));
    }
    Ok(Json(json!({"ok":true})))
}

fn hex(bytes: &[u8]) -> String {
    let mut encoded = String::with_capacity(bytes.len().saturating_mul(2));
    for byte in bytes {
        use std::fmt::Write as _;
        let _ = write!(encoded, "{byte:02x}");
    }
    encoded
}

#[cfg(test)]
#[path = "api_keys/tests.rs"]
mod tests;
