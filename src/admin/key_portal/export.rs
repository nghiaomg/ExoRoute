//! Bounded per-key usage export rows and CSV rendering.
//!
//! Rows are read through the per-API-key secondary index written in the
//! same transaction as each request log, and CSV cells are neutralized
//! against spreadsheet formula injection.

use crate::infra::db::RequestLogStore;
use crate::infra::storage::StorageError;
use serde_json::{Value, json};

/// Rows emitted per export; exports stop at this bound.
pub(crate) const MAX_EXPORT_ROWS: usize = 200;
/// Index entries examined per page while paging one key's export.
pub(crate) const MAX_EXPORT_SCAN: usize = 512;
/// Newest requests surfaced on the portal stats view.
pub(crate) const MAX_RECENT_REQUESTS: usize = 64;
/// Index entries examined for the portal stats recent-requests scan.
pub(crate) const MAX_LOG_SCAN: usize = 512;

/// One bounded export page. `truncated` is true when the key has more rows
/// than the export returned, so callers can say so instead of silently
/// presenting a partial file as complete. `next_cursor` carries the
/// per-key index position to resume from when a client wants the rest.
pub(crate) struct ExportRows {
    pub(crate) rows: Vec<Value>,
    pub(crate) truncated: bool,
    pub(crate) next_cursor: Option<String>,
}

/// Bounded, key-scoped request rows for CSV/JSON export. Reads through the
/// per-key secondary index created in the same write transaction as each
/// log row, so a key whose rows sit beyond the first page of the whole
/// table is still exported in full (up to the row bound), and pages by
/// cursor instead of materializing the key's whole history.
pub(crate) async fn export_rows(
    state: &crate::state::AdminRuntime,
    key_id: &str,
) -> Result<ExportRows, StorageError> {
    export_rows_after(state, key_id, None).await
}

/// Continues an export from a cursor returned by a previous page. The
/// cursor is the raw per-key index key; clients treat it as opaque.
pub(crate) async fn export_rows_after(
    state: &crate::state::AdminRuntime,
    key_id: &str,
    after: Option<&str>,
) -> Result<ExportRows, StorageError> {
    let key_id = key_id.to_owned();
    let after = after.map(str::to_owned);
    state
        .db
        .read(move |transaction| {
            let prefix = crate::infra::db::request_log_api_key_index_prefix(&key_id)?;
            let mut output = Vec::new();
            let mut cursor: Option<String> = after;
            loop {
                let page = transaction.request_log_index_page(
                    &prefix,
                    cursor.as_deref(),
                    MAX_EXPORT_SCAN.saturating_add(1),
                )?;
                if page.is_empty() {
                    break;
                }
                let page_len = page.len();
                for (index_key, id) in page {
                    cursor = Some(index_key);
                    let record = transaction.request_log_record(&id)?.ok_or_else(|| {
                        StorageError::Invalid(
                            "request log index points to a missing record".to_owned(),
                        )
                    })?;
                    // The index is derived state; the primary row remains
                    // authoritative, so a stale entry can never leak another
                    // key's rows into this export.
                    if record.optional_text("api_key_id")? != Some(key_id.as_str()) {
                        continue;
                    }
                    output.push(json!({
                        "timestamp": record.text("created_at")?,
                        "model": record.text("model")?,
                        "provider": record.optional_text("provider_id")?,
                        "status_code": record.integer("status")?,
                        "input_tokens": record.optional_integer("input_tokens")?.unwrap_or(0),
                        "output_tokens": record.optional_integer("output_tokens")?.unwrap_or(0),
                        "cached_tokens": record.optional_integer("cached_tokens")?.unwrap_or(0),
                        "latency_ms": record.integer("duration_ms")?,
                        "cost_micro_usd": record.optional_integer("cost_micro_usd")?,
                    }));
                    if output.len() >= MAX_EXPORT_ROWS {
                        // Probe one more matching row so `truncated` means
                        // "more rows exist", not merely "bound reached".
                        let has_more = transaction
                            .request_log_index_page(&prefix, cursor.as_deref(), 1)?
                            .into_iter()
                            .any(|(_, probe_id)| {
                                matches!(
                                    transaction.request_log_record(&probe_id),
                                    Ok(Some(record))
                                        if record.optional_text("api_key_id").ok().flatten()
                                            == Some(key_id.as_str())
                                )
                            });
                        return Ok(ExportRows {
                            truncated: has_more,
                            next_cursor: if has_more { cursor } else { None },
                            rows: output,
                        });
                    }
                }
                if page_len <= MAX_EXPORT_SCAN {
                    break;
                }
            }
            Ok(ExportRows {
                rows: output,
                truncated: false,
                next_cursor: None,
            })
        })
        .await
}

pub(crate) fn csv_cell(value: &str) -> String {
    // A cell whose first content character (after any surrounding whitespace)
    // is a formula trigger (=, +, -, @, |, %) or starts with a tab/CR is
    // executed as a formula by spreadsheet applications when the export is
    // opened. Quote it behind a leading apostrophe so the spreadsheet
    // treats it as text.
    let trimmed = value.trim_start_matches([' ', '\t']);
    let formula_risk = trimmed
        .chars()
        .next()
        .is_some_and(|first| matches!(first, '=' | '+' | '-' | '@' | '|' | '%' | '\t' | '\r'));
    let needs_quotes = value
        .bytes()
        .any(|byte| byte == b',' || byte == b'"' || byte == b'\n' || byte == b'\r');
    let guarded = if formula_risk {
        format!("'{value}")
    } else {
        value.to_owned()
    };
    if needs_quotes {
        format!("\"{}\"", guarded.replace('"', "\"\""))
    } else {
        guarded
    }
}

pub(crate) fn usage_csv(requests: &[Value]) -> String {
    let mut out = String::from(
        "timestamp,model,provider,status_code,input_tokens,output_tokens,cached_tokens,latency_ms,cost_micro_usd\n",
    );
    for row in requests {
        let cell = |field: &str| -> String {
            match row.get(field) {
                Some(Value::String(value)) => csv_cell(value),
                Some(Value::Number(value)) => value.to_string(),
                _ => String::new(),
            }
        };
        out.push_str(
            &[
                cell("timestamp"),
                cell("model"),
                cell("provider"),
                cell("status_code"),
                cell("input_tokens"),
                cell("output_tokens"),
                cell("cached_tokens"),
                cell("latency_ms"),
                cell("cost_micro_usd"),
            ]
            .join(","),
        );
        out.push('\n');
    }
    out
}

pub(crate) async fn recent_requests(
    state: &crate::state::AdminRuntime,
    key_id: &str,
) -> Result<Vec<Value>, StorageError> {
    let key_id = key_id.to_owned();
    state
        .db
        .read(move |transaction| {
            let prefix = crate::infra::db::request_log_api_key_index_prefix(&key_id)?;
            let mut requests = Vec::new();
            // Newest first: walk the per-key index in reverse. The primary
            // row stays authoritative, so a stale index entry is skipped
            // rather than trusted.
            let page = transaction.request_log_index_reverse_page(&prefix, None, MAX_LOG_SCAN)?;
            for (_, id) in page {
                let record = transaction.request_log_record(&id)?.ok_or_else(|| {
                    StorageError::Invalid("request log index points to a missing record".to_owned())
                })?;
                if record.optional_text("api_key_id")? != Some(key_id.as_str()) {
                    continue;
                }
                requests.push(json!({
                    "id": record.text("id")?,
                    "timestamp": record.text("created_at")?,
                    "model": record.text("model")?,
                    "provider": record.optional_text("provider_id")?,
                    "status_code": record.integer("status")?,
                    "input_tokens": record.optional_integer("input_tokens")?.unwrap_or(0),
                    "output_tokens": record.optional_integer("output_tokens")?.unwrap_or(0),
                    "cached_tokens": record.optional_integer("cached_tokens")?.unwrap_or(0),
                    "latency_ms": record.integer("duration_ms")?,
                    "cost_micro_usd": record.optional_integer("cost_micro_usd")?,
                }));
                if requests.len() >= MAX_RECENT_REQUESTS {
                    break;
                }
            }
            Ok(requests)
        })
        .await
}
