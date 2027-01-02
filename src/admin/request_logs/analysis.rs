//! Latency percentiles, recurring errors and cost breakdowns over the retained
//! request logs of a time range.

use super::*;
use crate::infra::db::RequestLogStore;
use crate::infra::db::stores::{ApiKeyStore, ProviderReadStore};
use crate::infra::storage::{ReadTxn, Record, StorageError};
use serde::Deserialize;
use std::collections::HashMap;

const MAX_SCANNED: usize = 100_000;
const MAX_GROUPS: usize = 500;
const MAX_ERROR_CHARS: usize = 160;
const TOP_COSTS: usize = 20;
const TOP_ERRORS: usize = 15;

#[derive(Debug, Deserialize, Default)]
pub(crate) struct AnalysisQuery {
    pub(super) range: Option<String>,
}

#[derive(Default, Clone, Copy)]
struct Spend {
    requests: u64,
    cost_micro_usd: i64,
}

#[derive(Default)]
struct Totals {
    requests: u64,
    failures: u64,
    durations: Vec<i64>,
    first_outputs: Vec<i64>,
    models: HashMap<String, Spend>,
    providers: HashMap<String, Spend>,
    keys: HashMap<String, Spend>,
    errors: HashMap<(i64, String), u64>,
}

impl Totals {
    fn add(&mut self, record: &Record) -> Result<(), StorageError> {
        let status = record.integer("status")?;
        let cost = record.optional_integer("cost_micro_usd")?.unwrap_or(0);
        self.requests += 1;
        self.durations.push(record.integer("duration_ms")?);
        if let Some(value) = record.optional_integer("first_output_ms")? {
            self.first_outputs.push(value);
        }
        spend(&mut self.models, Some(record.text("model")?), cost);
        spend(
            &mut self.providers,
            record.optional_text("provider_id")?,
            cost,
        );
        spend(&mut self.keys, record.optional_text("api_key_id")?, cost);
        if !(200..300).contains(&status) {
            self.failures += 1;
            let shape = error_shape(record.optional_text("error")?.unwrap_or_default());
            let group = (status, shape);
            if self.errors.len() < MAX_GROUPS || self.errors.contains_key(&group) {
                *self.errors.entry(group).or_default() += 1;
            }
        }
        Ok(())
    }
}

fn spend(groups: &mut HashMap<String, Spend>, name: Option<&str>, cost: i64) {
    let name = name.unwrap_or_default();
    if groups.len() >= MAX_GROUPS && !groups.contains_key(name) {
        return;
    }
    let entry = groups.entry(name.to_owned()).or_default();
    entry.requests += 1;
    entry.cost_micro_usd = entry.cost_micro_usd.saturating_add(cost);
}

/// Replaces the parts of a message that differ between occurrences (numbers,
/// ids) so equivalent errors group together.
pub(crate) fn error_shape(message: &str) -> String {
    let mut shape = String::new();
    for word in message.split_whitespace() {
        if !shape.is_empty() {
            shape.push(' ');
        }
        let digits = word.bytes().filter(u8::is_ascii_digit).count();
        if digits >= 6 {
            shape.push('#');
        } else {
            let mut in_number = false;
            for character in word.chars() {
                if !character.is_ascii_digit() {
                    shape.push(character);
                } else if !in_number {
                    shape.push('#');
                }
                in_number = character.is_ascii_digit();
            }
        }
        if shape.chars().count() >= MAX_ERROR_CHARS {
            break;
        }
    }
    shape.chars().take(MAX_ERROR_CHARS).collect()
}

/// Nearest-rank percentiles of the samples, or `null` without any.
fn percentiles(mut samples: Vec<i64>) -> Value {
    if samples.is_empty() {
        return Value::Null;
    }
    samples.sort_unstable();
    let at = |percent: usize| samples[(samples.len() * percent).div_ceil(100).max(1) - 1];
    json!({"p50": at(50), "p95": at(95), "p99": at(99), "samples": samples.len()})
}

fn top_spend(
    groups: HashMap<String, Spend>,
    mut name_of: impl FnMut(&str) -> Result<Option<String>, StorageError>,
) -> Result<Vec<Value>, StorageError> {
    let mut rows = groups.into_iter().collect::<Vec<_>>();
    rows.sort_by(|a, b| {
        (b.1.cost_micro_usd, b.1.requests, &a.0).cmp(&(a.1.cost_micro_usd, a.1.requests, &b.0))
    });
    rows.truncate(TOP_COSTS);
    rows.into_iter()
        .map(|(id, spend)| {
            Ok(json!({
                "id": id,
                // Rows without a provider or key group under an empty id.
                "name": if id.is_empty() { None } else { name_of(&id)? },
                "requests": spend.requests,
                "cost_micro_usd": spend.cost_micro_usd,
            }))
        })
        .collect()
}

fn record_name(record: Option<Record>) -> Result<Option<String>, StorageError> {
    match record {
        Some(record) => Ok(record.optional_text("name")?.map(str::to_owned)),
        None => Ok(None),
    }
}

/// Scans newest first and stops at the first row older than `cutoff`.
fn collect(transaction: &ReadTxn<'_, '_>, cutoff: u64) -> Result<(Totals, bool), StorageError> {
    let mut totals = Totals::default();
    let mut after: Option<String> = None;
    let mut scanned = 0;
    loop {
        let page = transaction.request_log_index_reverse_page(
            crate::infra::db::REQUEST_LOG_INDEX_PREFIX,
            after.as_deref(),
            512,
        )?;
        let page_len = page.len();
        for (index_key, id) in page {
            after = Some(index_key);
            let record = transaction.request_log_record(&id)?.ok_or_else(|| {
                StorageError::Invalid("request log index points to a missing record".to_owned())
            })?;
            let created_at =
                crate::support::calendar::parse_utc_timestamp(record.text("created_at")?)
                    .ok_or_else(|| {
                        StorageError::Invalid("request log timestamp is malformed".to_owned())
                    })?;
            if created_at < cutoff {
                return Ok((totals, false));
            }
            if scanned == MAX_SCANNED {
                return Ok((totals, true));
            }
            scanned += 1;
            totals.add(&record)?;
        }
        if page_len < 512 {
            return Ok((totals, false));
        }
    }
}

pub(crate) async fn analyze_requests(
    State(state): State<crate::state::AdminRuntime>,
    Query(query): Query<AnalysisQuery>,
) -> ApiResult {
    let hours = match query.range.as_deref().unwrap_or("24h") {
        "24h" => 24,
        "7d" => 7 * 24,
        "30d" => 30 * 24,
        _ => {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "Range must be 24h, 7d or 30d.",
            ));
        }
    };
    let cutoff = crate::support::clock::unix_seconds().saturating_sub(hours * 3600);
    let cutoff = u64::try_from(cutoff).unwrap_or(0);
    let body = state
        .db
        .read(move |transaction| {
            let (totals, partial) = collect(transaction, cutoff)?;
            let mut errors = totals.errors.into_iter().collect::<Vec<_>>();
            errors.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
            errors.truncate(TOP_ERRORS);
            Ok(json!({
                "requests": totals.requests,
                "failures": totals.failures,
                "partial": partial,
                "duration_ms": percentiles(totals.durations),
                "first_output_ms": percentiles(totals.first_outputs),
                "models": top_spend(totals.models, |_| Ok(None))?,
                "providers": top_spend(totals.providers, |id| {
                    record_name(transaction.provider_record(id)?)
                })?,
                "api_keys": top_spend(totals.keys, |id| {
                    record_name(transaction.api_key_record(id)?)
                })?,
                "errors": errors
                    .into_iter()
                    .map(|((status, message), count)| {
                        json!({"status": status, "message": message, "count": count})
                    })
                    .collect::<Vec<_>>(),
            }))
        })
        .await
        .map_err(internal)?;
    Ok(Json(body))
}
