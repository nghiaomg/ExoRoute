//! Request-log administration: paginated history, live SSE stream,
//! deletion, and cursor handling for the requests page.

use super::*;
use crate::infra::db::RequestLogStore;
use crate::infra::db::proxies::ProxyRecordStore;
use crate::infra::db::stores::ApiKeyStore;
use crate::infra::storage::StorageError;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::Deserialize;
use std::collections::HashMap;

/// Scan budget for one admin page. 5,000 instead of 100,000: a filter so
/// sparse that nothing in the newest 5,000 logs matches returns an honest
/// "scan truncated" signal instead of holding a read transaction open
/// while it walks an effectively unbounded slice of history.
const MAX_REQUEST_SCAN_ROWS: usize = 5_000;

#[derive(Debug, Deserialize, Default)]
pub(crate) struct RequestLogQuery {
    pub(super) limit: Option<i64>,
    pub(super) cursor: Option<String>,
    pub(super) api_key_id: Option<String>,
    pub(super) model: Option<String>,
    pub(super) provider_id: Option<String>,
    pub(super) status: Option<String>,
    pub(super) created_after: Option<String>,
    pub(super) created_before: Option<String>,
    pub(super) q: Option<String>,
}

struct RequestLogCursor {
    created_at: String,
    id: String,
}

pub(crate) async fn list_requests(
    State(state): State<crate::state::AdminRuntime>,
    Query(query): Query<RequestLogQuery>,
) -> ApiResult {
    let limit = query.limit.unwrap_or(50);
    if !(1..=200).contains(&limit) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "Request page size must be between 1 and 200.",
        ));
    }
    let cursor = query
        .cursor
        .as_deref()
        .map(decode_request_cursor)
        .transpose()?;
    let created_after = parse_request_time_bound(query.created_after.as_deref(), "created_after")?;
    let created_before =
        parse_request_time_bound(query.created_before.as_deref(), "created_before")?;
    if let (Some(after), Some(before)) = (created_after, created_before)
        && after > before
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "created_after must not be after created_before.",
        ));
    }
    let api_key_id = request_filter(query.api_key_id, "API key ID")?;
    let model = request_filter(query.model, "model")?;
    let provider_id = request_filter(query.provider_id, "provider ID")?;
    let search = request_filter(query.q, "request search")?.map(|value| value.to_lowercase());
    let status = match query
        .status
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        None => None,
        Some("success") => Some(RequestStatusFilter::Success),
        Some("failure") => Some(RequestStatusFilter::Failure),
        Some("2xx") => Some(RequestStatusFilter::CodeRange(200, 300)),
        Some("4xx") => Some(RequestStatusFilter::CodeRange(400, 500)),
        Some("5xx") => Some(RequestStatusFilter::CodeRange(500, 600)),
        Some(value) => match value.parse::<i64>() {
            Ok(status) if (100..=599).contains(&status) => Some(RequestStatusFilter::Code(status)),
            _ => {
                return Err(fail(
                    StatusCode::BAD_REQUEST,
                    "Status must be success, failure, or an HTTP status from 100 to 599.",
                ));
            }
        },
    };

    let after = cursor
        .as_ref()
        .map(|cursor| crate::infra::db::request_log_index_key(&cursor.created_at, &cursor.id))
        .transpose()
        .map_err(internal)?;
    let limit = usize::try_from(limit).map_err(internal)?;
    let api_key_filter = api_key_id;
    let model_filter = model;
    let provider_filter = provider_id;
    let created_after_filter = created_after;
    let created_before_filter = created_before;
    let search_filter = search;
    // Index prefix for the page scan. A concrete api_key_id filter scans
    // only that key's slice of the per-key index (newest first via the same
    // reverse scan); everything else keeps the global time index. The
    // `unknown` marker has no per-key slice (rows without a key carry no
    // per-key entry), so it stays on the global scan.
    let api_key_unknown = api_key_filter
        .as_deref()
        .is_some_and(|filter| filter.eq_ignore_ascii_case("unknown"));
    let (scan_prefix, after_key) = match api_key_filter.as_deref() {
        Some(filter) if !api_key_unknown => {
            let prefix =
                crate::infra::db::request_log_api_key_index_prefix(filter).map_err(internal)?;
            // Translate the global cursor into the per-key key space:
            // `<prefix><created_at>/<id>`.
            let after_key = cursor
                .as_ref()
                .map(|cursor| format!("{prefix}{}/{}", cursor.created_at, cursor.id));
            (prefix, after_key)
        }
        _ => (crate::infra::db::REQUEST_LOG_INDEX_PREFIX.to_owned(), after),
    };
    // Time bounds as index-key bounds in the stored `YYYY-MM-DD HH:MM:SS`
    // key space. Indexes order lexicographically, so an upper bound is a
    // seek start (keys strictly below it) and a lower bound is an early
    // stop once the newest-first scan walks past it.
    let after_key_bound = format_utc_bound(created_after_filter, false);
    let before_key_bound = format_utc_bound(created_before_filter, true);
    // An upper time bound seeks directly instead of scanning newer rows:
    // the reverse scan starts below `<prefix><before+1s>/`, which admits
    // exactly the rows at or before the bound second.
    let after_key = match before_key_bound.as_deref() {
        Some(before_utc) => {
            let upper = format!("{scan_prefix}{before_utc}/");
            match after_key {
                Some(existing) if existing < upper => Some(existing),
                _ => Some(upper),
            }
        }
        None => after_key,
    };
    let (requests, next_cursor, scan_truncated) = state
        .db
        .read(move |transaction| {
            let mut rows = Vec::<(Value, String, String)>::with_capacity(limit.saturating_add(1));
            let mut proxy_ids = std::collections::BTreeSet::new();
            // Resolve API key display names once per distinct id on the
            // page instead of once per scanned row (search + projection
            // previously cost two gets per candidate row).
            let mut api_key_names: HashMap<String, Option<String>> = HashMap::new();
            macro_rules! resolve_key_name {
                ($key_id:expr) => {{
                    let resolved_key_id: &str = $key_id;
                    if let Some(cached) = api_key_names.get(resolved_key_id) {
                        cached.clone()
                    } else {
                        let name = transaction
                            .api_key_record(resolved_key_id)?
                            .and_then(|key| {
                                key.optional_text("name").ok().flatten().map(str::to_owned)
                            });
                        api_key_names.insert(resolved_key_id.to_owned(), name.clone());
                        name
                    }
                }};
            }
            let mut next_key = after_key.clone();
            let mut scanned = 0usize;
            let mut exhausted = false;
            let mut scan_truncated = false;
            while rows.len() <= limit && !exhausted {
                let remaining = MAX_REQUEST_SCAN_ROWS.saturating_sub(scanned);
                if remaining == 0 {
                    scan_truncated = true;
                    break;
                }
                let batch_limit = remaining.min(256);
                // The ascending index exists in every request-log format. Reading it in
                // reverse keeps installations created before the descending index usable.
                let page = transaction.request_log_index_reverse_page(
                    &scan_prefix,
                    next_key.as_deref(),
                    batch_limit,
                )?;
                if page.is_empty() {
                    break;
                }
                let page_len = page.len();
                for (index_key, id) in page {
                    next_key = Some(index_key);
                    scanned += 1;
                    // An orphan index entry (record pruned or lost) must
                    // not poison the whole page: skip it and keep scanning.
                    // Startup index repair reconciles the index; one stale
                    // entry is not a reason to blank the requests page.
                    let Some(record) = transaction.request_log_record(&id)? else {
                        continue;
                    };
                    // Index-key time bounds: the scan walks newest-first, so
                    // once past the lower bound every remaining row is older
                    // and the scan can stop instead of filtering further.
                    if let (Some(lower), Some(row_key)) =
                        (after_key_bound.as_deref(), next_key.as_ref())
                    {
                        let created_part = row_key
                            .strip_prefix(&scan_prefix)
                            .and_then(|suffix| suffix.split_once('/'))
                            .map(|(created_at, _)| created_at);
                        if created_part.is_some_and(|created_at| created_at < lower) {
                            exhausted = true;
                            break;
                        }
                    }
                    let row_api_key_id = record.optional_text("api_key_id")?;
                    let matches_api_key = match api_key_filter.as_deref() {
                        Some(filter) if filter.eq_ignore_ascii_case("unknown") => {
                            row_api_key_id.is_none()
                        }
                        Some(filter) => row_api_key_id == Some(filter),
                        None => true,
                    };
                    let matches_model = match model_filter.as_deref() {
                        Some(filter) => record.text("model")? == filter,
                        None => true,
                    };
                    let matches_provider = match provider_filter.as_deref() {
                        Some(filter) => record.optional_text("provider_id")? == Some(filter),
                        None => true,
                    };
                    let code = record.integer("status")?;
                    let matches_status = match status {
                        Some(RequestStatusFilter::Success) => (200..300).contains(&code),
                        Some(RequestStatusFilter::Failure) => !(200..300).contains(&code),
                        Some(RequestStatusFilter::Code(expected)) => code == expected,
                        Some(RequestStatusFilter::CodeRange(low, high)) => {
                            (low..high).contains(&code)
                        }
                        None => true,
                    };
                    // The index-key bounds above already enforce the time
                    // window for well-formed stored timestamps (the only
                    // shape the writer emits); keep the epoch check as the
                    // authoritative filter for any legacy odd shapes.
                    let matches_time = match (created_after_filter, created_before_filter) {
                        (None, None) => true,
                        (Some(after), None) => {
                            parse_request_created_at_epoch(record.text("created_at")?)
                                .is_some_and(|value| value >= after)
                        }
                        (None, Some(before)) => {
                            parse_request_created_at_epoch(record.text("created_at")?)
                                .is_some_and(|value| value <= before)
                        }
                        (Some(after), Some(before)) => {
                            parse_request_created_at_epoch(record.text("created_at")?)
                                .is_some_and(|value| (after..=before).contains(&value))
                        }
                    };
                    if !(matches_api_key
                        && matches_model
                        && matches_provider
                        && matches_status
                        && matches_time)
                    {
                        continue;
                    }
                    if let Some(needle) = search_filter.as_deref() {
                        let route_alias = record.text("route_alias")?;
                        let model_value = record.text("model")?;
                        let row_provider_id = record.optional_text("provider_id")?;
                        let api_key_name_for_search = match row_api_key_id {
                            Some(key_id) => resolve_key_name!(key_id),
                            None => None,
                        };
                        let haystack = [
                            model_value.to_lowercase(),
                            route_alias.to_lowercase(),
                            api_key_name_for_search.unwrap_or_default().to_lowercase(),
                            row_provider_id.unwrap_or_default().to_lowercase(),
                        ]
                        .join(" ");
                        if !haystack.contains(needle) {
                            continue;
                        }
                    }
                    // A key deleted after its request ran has no name left, so
                    // the row reports the name as unknown. The raw key id stays
                    // in `api_key_id` for filtering, but it is never presented
                    // as if it were the key's name.
                    let api_key_name = match row_api_key_id {
                        Some(key_id) => resolve_key_name!(key_id),
                        None => None,
                    };
                    let row_proxy_id = record.optional_text("proxy_id")?.map(str::to_owned);
                    if let Some(proxy_id) = row_proxy_id.as_deref() {
                        proxy_ids.insert(proxy_id.to_owned());
                    }
                    let created_at = record.text("created_at")?.to_owned();
                    // Emit a strict RFC3339 UTC instant so browsers never read the
                    // bare `YYYY-MM-DD HH:MM:SS` value as local time.
                    let created_at_iso = if created_at.contains('T') || created_at.ends_with('Z') {
                        created_at.clone()
                    } else {
                        format!("{}Z", created_at.replacen(' ', "T", 1))
                    };
                    rows.push((
                        json!({
                            "id": id.clone(),
                            "request_id": record.text("request_id")?,
                            "route_alias": record.text("route_alias")?,
                            "provider_id": record.optional_text("provider_id")?,
                            "api_key_id": row_api_key_id,
                            "api_key_name": api_key_name,
                            "model": record.text("model")?,
                            "client_protocol": record.text("client_protocol")?,
                            "upstream_protocol": record.optional_text("upstream_protocol")?,
                            "proxy_id": row_proxy_id,
                            "status": code,
                            "duration_ms": record.integer("duration_ms")?,
                            "input_tokens": record.optional_integer("input_tokens")?,
                            "output_tokens": record.optional_integer("output_tokens")?,
                            "cached_tokens": record.optional_integer("cached_tokens")?,
                            "cache_input_tokens": record.optional_integer("cache_input_tokens")?,
                            "reasoning_effort": record.optional_text("reasoning_effort")?,
                            "cost_micro_usd": record.optional_integer("cost_micro_usd")?,
                            "error": record.optional_text("error")?,
                            "created_at": created_at_iso
                        }),
                        created_at,
                        id,
                    ));
                    if rows.len() > limit {
                        break;
                    }
                }
                if page_len < batch_limit {
                    exhausted = true;
                }
            }
            // Proxy display names are resolved for the page's distinct proxy
            // ids in one bounded pass: at most one primary-key get per id on
            // a page of at most 200 rows, never a table scan. A proxy deleted
            // after its request ran has no name left, so the row reports
            // nulls instead of presenting the raw id as a name.
            let mut proxy_names = HashMap::with_capacity(proxy_ids.len());
            for proxy_id in &proxy_ids {
                let name = match transaction.proxy_record(proxy_id)? {
                    Some(proxy) => proxy.optional_text("name")?.map(str::to_owned),
                    None => None,
                };
                proxy_names.insert(proxy_id.clone(), name);
            }
            for (row, _, _) in rows.iter_mut() {
                let resolved = row
                    .get("proxy_id")
                    .and_then(Value::as_str)
                    .and_then(|proxy_id| proxy_names.get(proxy_id).cloned().flatten());
                row["proxy_name"] = json!(resolved);
            }
            let has_more = rows.len() > limit;
            rows.truncate(limit);
            let next_cursor = if has_more {
                rows.last()
                    .map(|(_, created_at, id)| encode_request_cursor(created_at, id))
            } else {
                None
            };
            Ok((
                rows.into_iter().map(|(row, _, _)| row).collect::<Vec<_>>(),
                next_cursor,
                scan_truncated,
            ))
        })
        .await
        .map_err(internal)?;
    Ok(Json(json!({
        "requests": requests,
        "next_cursor": next_cursor,
        "page_size": limit,
        "scan_truncated": scan_truncated,
    })))
}

/// Newest request-log page, newest first, with proxy display names resolved
/// for the page's distinct proxy ids. Shared by the dashboard aggregate so
/// the home page's Recent Requests panel reads the same row shape as the
/// requests page without a second round trip. A missing log record behind
/// an index entry is skipped here, exactly as on the page endpoint: the
/// aggregate must still render when one stale index entry exists.
pub(crate) async fn recent_requests_page(
    db: &crate::infra::storage::Database,
    limit: usize,
) -> Result<Vec<Value>, StorageError> {
    db.read(move |transaction| {
        let mut rows: Vec<Value> = Vec::with_capacity(limit);
        let mut next_key: Option<String> = None;
        let mut scanned = 0usize;
        let mut proxy_ids = std::collections::BTreeSet::new();
        while rows.len() < limit {
            let remaining = MAX_REQUEST_SCAN_ROWS.saturating_sub(scanned);
            if remaining == 0 {
                break;
            }
            let batch_limit = remaining.min(256);
            let page = transaction.request_log_index_reverse_page(
                crate::infra::db::REQUEST_LOG_INDEX_PREFIX,
                next_key.as_deref(),
                batch_limit,
            )?;
            if page.is_empty() {
                break;
            }
            let page_len = page.len();
            for (index_key, id) in page {
                next_key = Some(index_key);
                scanned += 1;
                let Some(record) = transaction.request_log_record(&id)? else {
                    continue;
                };
                let row_proxy_id = record.optional_text("proxy_id")?.map(str::to_owned);
                if let Some(proxy_id) = row_proxy_id.as_deref() {
                    proxy_ids.insert(proxy_id.to_owned());
                }
                let created_at = record.text("created_at")?.to_owned();
                let created_at_iso = if created_at.contains('T') || created_at.ends_with('Z') {
                    created_at.clone()
                } else {
                    format!("{}Z", created_at.replacen(' ', "T", 1))
                };
                rows.push(json!({
                    "id": id,
                    "request_id": record.text("request_id")?,
                    "route_alias": record.text("route_alias")?,
                    "provider_id": record.optional_text("provider_id")?,
                    "api_key_id": record.optional_text("api_key_id")?,
                    "api_key_name": Value::Null,
                    "model": record.text("model")?,
                    "client_protocol": record.text("client_protocol")?,
                    "upstream_protocol": record.optional_text("upstream_protocol")?,
                    "proxy_id": row_proxy_id,
                    "status": record.integer("status")?,
                    "duration_ms": record.integer("duration_ms")?,
                    "input_tokens": record.optional_integer("input_tokens")?,
                    "output_tokens": record.optional_integer("output_tokens")?,
                    "cached_tokens": record.optional_integer("cached_tokens")?,
                    "cache_input_tokens": record.optional_integer("cache_input_tokens")?,
                    "reasoning_effort": record.optional_text("reasoning_effort")?,
                    "cost_micro_usd": record.optional_integer("cost_micro_usd")?,
                    "error": record.optional_text("error")?,
                    "created_at": created_at_iso,
                }));
                if rows.len() >= limit {
                    break;
                }
            }
            if page_len < batch_limit {
                break;
            }
        }
        let mut proxy_names = HashMap::with_capacity(proxy_ids.len());
        for proxy_id in &proxy_ids {
            let name = match transaction.proxy_record(proxy_id)? {
                Some(proxy) => proxy.optional_text("name")?.map(str::to_owned),
                None => None,
            };
            proxy_names.insert(proxy_id.clone(), name);
        }
        for row in rows.iter_mut() {
            let resolved = row
                .get("proxy_id")
                .and_then(Value::as_str)
                .and_then(|proxy_id| proxy_names.get(proxy_id).cloned().flatten());
            row["proxy_name"] = json!(resolved);
        }
        Ok(rows)
    })
    .await
}

#[derive(Clone, Copy)]
enum RequestStatusFilter {
    Success,
    Failure,
    Code(i64),
    CodeRange(i64, i64),
}

fn parse_request_time_bound(
    value: Option<&str>,
    name: &str,
) -> Result<Option<i64>, (StatusCode, Json<Value>)> {
    let Some(value) = value.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    super::key_portal::parse_rfc3339_epoch(value)
        .map(Some)
        .ok_or_else(|| {
            fail(
                StatusCode::BAD_REQUEST,
                format!("The {name} filter must be an RFC3339 timestamp."),
            )
        })
}

fn parse_request_created_at_epoch(value: &str) -> Option<i64> {
    if value.contains('T') {
        super::key_portal::parse_rfc3339_epoch(value)
    } else {
        let iso = format!("{}Z", value.replacen(' ', "T", 1));
        super::key_portal::parse_rfc3339_epoch(&iso)
    }
}

/// Formats an epoch time bound in the stored `YYYY-MM-DD HH:MM:SS` key
/// space the time-ordered indexes are keyed by. With `exclusive_right` the
/// bound is the first excluded second (`epoch + 1`), matching the
/// inclusive `created_before`/`created_after` query semantics.
fn format_utc_bound(epoch: Option<i64>, exclusive_right: bool) -> Option<String> {
    let epoch = epoch?;
    let seconds = if exclusive_right {
        epoch.saturating_add(1)
    } else {
        epoch
    };
    let seconds = u64::try_from(seconds.max(0)).ok()?;
    Some(crate::infra::db::format_utc_timestamp(seconds))
}

fn request_filter(
    value: Option<String>,
    name: &str,
) -> Result<Option<String>, (StatusCode, Json<Value>)> {
    let Some(value) = value
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
    else {
        return Ok(None);
    };
    if value.chars().count() > 256
        || value
            .bytes()
            .any(|byte| byte == 0 || byte.is_ascii_control())
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            format!("The {name} filter is invalid or too long."),
        ));
    }
    Ok(Some(value))
}

fn decode_request_cursor(value: &str) -> Result<RequestLogCursor, (StatusCode, Json<Value>)> {
    let invalid = || {
        fail(
            StatusCode::BAD_REQUEST,
            "The request log cursor is invalid.",
        )
    };
    if value.is_empty() || value.len() > 512 {
        return Err(invalid());
    }
    let decoded = URL_SAFE_NO_PAD.decode(value).map_err(|_| invalid())?;
    let decoded = String::from_utf8(decoded).map_err(|_| invalid())?;
    let (created_at, id) = decoded.split_once('\0').ok_or_else(invalid)?;
    if created_at.is_empty()
        || created_at.len() > 64
        || id.is_empty()
        || id.len() > 128
        || created_at.bytes().any(|byte| byte.is_ascii_control())
        || id.bytes().any(|byte| byte == 0 || byte.is_ascii_control())
    {
        return Err(invalid());
    }
    Ok(RequestLogCursor {
        created_at: created_at.to_owned(),
        id: id.to_owned(),
    })
}

fn encode_request_cursor(created_at: &str, id: &str) -> String {
    URL_SAFE_NO_PAD.encode(format!("{created_at}\0{id}"))
}
