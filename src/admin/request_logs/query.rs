//! Request-log administration: paginated history, live SSE stream,
//! deletion, and cursor handling for the requests page.

use super::*;
use crate::infra::db::RequestLogStore;
use crate::infra::db::proxies::ProxyRecordStore;
use crate::infra::db::stores::{ApiKeyStore, ProviderReadStore};
use crate::infra::storage::{StorageError, Table};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::Deserialize;
use std::collections::HashMap;

#[derive(Debug, Deserialize, Default)]
pub(crate) struct RequestLogQuery {
    pub(super) limit: Option<i64>,
    pub(super) cursor: Option<String>,
    pub(super) page: Option<usize>,
    pub(super) client_protocol: Option<String>,
    pub(super) api_key_id: Option<String>,
    pub(super) model: Option<String>,
    pub(super) provider_id: Option<String>,
    pub(super) route_id: Option<String>,
    pub(super) route_alias: Option<String>,
    pub(super) status: Option<String>,
    pub(super) created_after: Option<String>,
    pub(super) created_before: Option<String>,
    pub(super) q: Option<String>,
    pub(super) min_duration_ms: Option<i64>,
    pub(super) min_cost_micro_usd: Option<i64>,
    /// Only requests that needed more than one upstream attempt.
    pub(super) failover: Option<bool>,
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
    let numbered = query.page.is_some();
    let page = query.page.unwrap_or(1);
    let offset = page
        .checked_sub(1)
        .and_then(|index| index.checked_mul(limit as usize))
        .filter(|offset| *offset < 100_000)
        .ok_or_else(|| {
            fail(
                StatusCode::BAD_REQUEST,
                "Request page is outside the retained history limit.",
            )
        })?;
    if numbered && query.cursor.is_some() {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "Use a request page or a cursor, not both.",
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
    let route_id = request_filter(query.route_id, "route ID")?;
    let route_alias = request_filter(query.route_alias, "route alias")?;
    let provider_id = request_filter(query.provider_id, "provider ID")?;
    let client_protocol = request_filter(query.client_protocol, "client protocol")?;
    let search = request_filter(query.q, "request search")?.map(|value| value.to_lowercase());
    let min_duration = query.min_duration_ms.filter(|value| *value > 0);
    let min_cost = query.min_cost_micro_usd.filter(|value| *value > 0);
    let failover_only = query.failover == Some(true);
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
    let has_filters = api_key_filter.is_some()
        || model_filter.is_some()
        || provider_filter.is_some()
        || route_id.is_some()
        || route_alias.is_some()
        || status.is_some()
        || client_protocol.is_some()
        || search_filter.is_some()
        || created_after_filter.is_some()
        || created_before_filter.is_some()
        || min_duration.is_some()
        || min_cost.is_some()
        || failover_only;
    let count_matches = numbered && has_filters;
    let (requests, next_cursor, total, partial) = state.db
        .read(move |transaction| {
            let mut rows = Vec::<(Value, String, String)>::with_capacity(limit.saturating_add(1));
            let mut proxy_ids = std::collections::BTreeSet::new();
            let mut next_key = after;
            let mut scanned = 0usize;
            let mut matched = 0usize;
            let mut partial = false;
            let known_total = if numbered {
                let total = transaction.get::<i64>(Table::Meta, "request_log_count")?
                    .ok_or_else(|| StorageError::Invalid("request log counter is missing".to_owned()))?;
                Some(usize::try_from(total).map_err(|_| StorageError::Invalid("request log counter is invalid".to_owned()))?)
            } else {
                None
            };
            let mut exhausted = false;
            while (count_matches || rows.len() <= limit) && !exhausted {
                let remaining = 100_000usize.saturating_sub(scanned);
                if remaining == 0 {
                    if !numbered {
                        return Err(StorageError::Busy);
                    }
                    partial = known_total.is_some_and(|total| total > scanned);
                    break;
                }
                let batch_limit = remaining.min(256);
                // The ascending index exists in every request-log format. Reading it in
                // reverse keeps installations created before the descending index usable.
                let page = transaction.request_log_index_reverse_page(crate::infra::db::REQUEST_LOG_INDEX_PREFIX, next_key.as_deref(), batch_limit)?;
                if page.is_empty() {
                    break;
                }
                let page_len = page.len();
                for (index_key, id) in page {
                    next_key = Some(index_key);
                    scanned += 1;
                    if numbered && !has_filters && scanned <= offset {
                        continue;
                    }
                    let record = transaction.request_log_record(&id)?
                        .ok_or_else(|| {
                            StorageError::Invalid(
                                "request log index points to a missing record".to_owned(),
                            )
                        })?;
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
                    let matches_route = match (route_id.as_deref(), route_alias.as_deref()) {
                        (Some(id), alias) => match record.optional_text("route_id")? {
                            Some(stored) => stored == id,
                            None => alias == Some(record.text("route_alias")?),
                        },
                        (None, Some(alias)) => record.text("route_alias")? == alias,
                        (None, None) => true,
                    };
                    let code = record.integer("status")?;
                    let matches_status = match status {
                        Some(RequestStatusFilter::Success) => (200..300).contains(&code),
                        Some(RequestStatusFilter::Failure) => !(200..300).contains(&code),
                        Some(RequestStatusFilter::Code(expected)) => code == expected,
                        Some(RequestStatusFilter::CodeRange(low, high)) => (low..high).contains(&code),
                        None => true,
                    };
                    let created_at_for_filter = record.text("created_at")?;
                    let created_epoch = parse_request_created_at_epoch(created_at_for_filter);
                    let matches_time = match (created_after_filter, created_before_filter) {
                        (None, None) => true,
                        (Some(after), None) => created_epoch.is_some_and(|value| value >= after),
                        (None, Some(before)) => created_epoch.is_some_and(|value| value <= before),
                        (Some(after), Some(before)) => created_epoch.is_some_and(|value| (after..=before).contains(&value)),
                    };
                    let matches_protocol = match client_protocol.as_deref() {
                        Some(protocol) => record.text("client_protocol")? == protocol,
                        None => true,
                    };
                    let matches_duration = match min_duration {
                        Some(minimum) => record.integer("duration_ms")? >= minimum,
                        None => true,
                    };
                    let matches_cost = match min_cost {
                        Some(minimum) => record.optional_integer("cost_micro_usd")?.is_some_and(|cost| cost >= minimum),
                        None => true,
                    };
                    let matches_failover = !failover_only
                        || record.optional_integer("attempts")?.is_some_and(|attempts| attempts > 1);
                    if !(matches_api_key && matches_model && matches_provider && matches_route && matches_status && matches_time && matches_protocol && matches_duration && matches_cost && matches_failover) {
                        continue;
                    }
                    if let Some(needle) = search_filter.as_deref() {
                        let route_alias = record.text("route_alias")?;
                        let model_value = record.text("model")?;
                        let row_provider_id = record.optional_text("provider_id")?;
                        let api_key_name_for_search = match row_api_key_id {
                            Some(key_id) => transaction
                                .api_key_record(key_id)?
                                .and_then(|key| key.optional_text("name").ok().flatten().map(str::to_owned)),
                            None => None,
                        };
                        let provider_name = match row_provider_id {
                            Some(id) => transaction.provider_record(id)?
                                .map(|provider| provider.optional_text("name").map(|name| name.map(str::to_owned)))
                                .transpose()?.flatten(),
                            None => None,
                        };
                        let haystack = [model_value, route_alias, api_key_name_for_search.as_deref().unwrap_or_default(),
                            row_provider_id.unwrap_or_default(), provider_name.as_deref().unwrap_or_default()].join(" ").to_lowercase();
                        if !haystack.contains(needle) {
                            continue;
                        }
                    }
                    if count_matches {
                        matched += 1;
                        if matched <= offset || rows.len() > limit {
                            continue;
                        }
                    }
                    // A key deleted after its request ran has no name left, so
                    // the row reports the name as unknown. The raw key id stays
                    // in `api_key_id` for filtering, but it is never presented
                    // as if it were the key's name.
                    let api_key_name = match row_api_key_id {
                        Some(key_id) => transaction
                            .api_key_record(key_id)?
                            .map(|key| key.optional_text("name").map(|name| name.map(str::to_owned)))
                            .transpose()?
                            .flatten(),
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
                            "provider_credential_id": record.optional_text("provider_credential_id")?,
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
                            "first_output_ms": record.optional_integer("first_output_ms")?,
                            "attempts": record.optional_integer("attempts")?,
                            "attempt_log": crate::infra::telemetry::attempt_log(&record)?,
                            "created_at": created_at_iso
                        }),
                        created_at,
                        id,
                    ));
                    if rows.len() > limit && !count_matches {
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
            let mut proxy_names =
                HashMap::with_capacity(proxy_ids.len());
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
                if count_matches { Some(matched) } else { known_total },
                partial,
            ))
        })
        .await
        .map_err(internal)?;
    let mut response = json!({"requests":requests,"next_cursor":next_cursor,"page_size":limit});
    if let Some(total) = total {
        response["page"] = json!(page);
        response["total"] = json!(total);
        response["page_count"] = json!(total.min(100_000).div_ceil(limit));
        response["partial"] = json!(partial);
    }
    Ok(Json(response))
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
