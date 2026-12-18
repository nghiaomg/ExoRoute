//! Per-key request-history aggregations for API-key administration.
//!
//! Every read goes through the per-API-key secondary index
//! (`request_log_by_api_key/<hash(key)>/...`) written in the same
//! transaction as each log row. Work is therefore proportional to the
//! requested keys' own history inside the window, never to total gateway
//! traffic: a busy key B cannot make key A's page slow. Each function's
//! scan stays bounded; hitting the bound reports `truncated: true` in the
//! result instead of silently understating the totals.

use super::history::history_cutoff;
use crate::infra::db::RequestLogStore;
use crate::infra::{
    db,
    storage::{Database, Record, StorageError},
};
use std::collections::{HashMap, HashSet};

use crate::infra::storage::validate_key;

pub(super) fn validate_api_key_dimension_id(api_key_id: &str) -> Result<(), StorageError> {
    if api_key_id.is_empty()
        || api_key_id.len() > 128
        || api_key_id
            .bytes()
            .any(|byte| byte == 0 || byte.is_ascii_control() || byte == b'/')
    {
        return Err(StorageError::Invalid(
            "API key ID is invalid or too long".to_owned(),
        ));
    }
    validate_key(api_key_id)
}

/// Per-key index entries examined per key in one metrics call.
pub(crate) const MAX_PER_KEY_METRIC_SCAN: usize = 10_000;
const METRIC_SCAN_PAGE: usize = 512;

fn index_created_at<'a>(index_key: &'a str, prefix: &str) -> Result<&'a str, StorageError> {
    index_key
        .strip_prefix(prefix)
        .and_then(|suffix| suffix.split_once('/'))
        .map(|(timestamp, _)| timestamp)
        .ok_or_else(|| StorageError::Invalid("request log time index is malformed".to_owned()))
}

/// Request-history summary for one page of gateway API keys. One bounded
/// reverse pass **per requested key** over its own index gathers requests,
/// successes, latency, tokens and spend; keys outside the page are never
/// visited.
#[derive(Debug, Clone, Default)]
pub(crate) struct ApiKeyModelMetrics {
    pub(crate) model: String,
    pub(crate) provider: Option<String>,
    pub(crate) requests: u64,
    pub(crate) input_tokens: u64,
    pub(crate) output_tokens: u64,
    pub(crate) cache_read_tokens: u64,
    pub(crate) cache_write_tokens: u64,
}

/// Per-model breakdown for one key, plus whether the per-key scan bound
/// stopped the walk before the window cutoff.
pub(crate) struct ApiKeyModelMetricsResult {
    pub(crate) rows: Vec<ApiKeyModelMetrics>,
    pub(crate) truncated: bool,
}

/// Reverse per-key-index pass for one key's per-model token/cache breakdown.
pub(crate) async fn api_key_model_metrics(
    db: &Database,
    api_key_id: &str,
    window_minutes: i64,
) -> Result<ApiKeyModelMetricsResult, StorageError> {
    validate_api_key_dimension_id(api_key_id)?;
    let key_id = api_key_id.to_owned();
    let cutoff = history_cutoff(window_minutes);
    let prefix = db::request_log_api_key_index_prefix(api_key_id)?;
    db.read(move |transaction| {
        let mut after = None::<String>;
        let mut scanned = 0_usize;
        let mut truncated = false;
        let mut models = HashMap::<(String, Option<String>), ApiKeyModelMetrics>::new();
        'scan: while scanned < MAX_PER_KEY_METRIC_SCAN {
            let limit = (MAX_PER_KEY_METRIC_SCAN - scanned).min(METRIC_SCAN_PAGE);
            let page =
                transaction.request_log_index_reverse_page(&prefix, after.as_deref(), limit)?;
            if page.is_empty() {
                break;
            }
            let page_len = page.len();
            for (index_key, log_id) in page {
                scanned = scanned.saturating_add(1);
                let created_at = index_created_at(&index_key, &prefix)?;
                let seconds = db::parse_utc_timestamp(created_at)
                    .map(|value| i64::try_from(value).unwrap_or(i64::MAX))
                    .ok_or_else(|| {
                        StorageError::Invalid("request log time index is malformed".to_owned())
                    })?;
                if seconds < cutoff {
                    break 'scan;
                }
                after = Some(index_key);
                let Some(record) = transaction.request_log_record(&log_id)? else {
                    return Err(StorageError::Invalid(
                        "request log index points to a missing record".to_owned(),
                    ));
                };
                // The index is derived state; the primary row stays
                // authoritative, so a stale entry can never leak another
                // key's rows into this breakdown.
                if record.optional_text("api_key_id")? != Some(&key_id) {
                    continue;
                }
                let model = record.text("model")?.to_owned();
                let provider = record.optional_text("provider_id")?.map(str::to_owned);
                let metrics = models
                    .entry((model.clone(), provider.clone()))
                    .or_insert_with(|| ApiKeyModelMetrics {
                        model,
                        provider,
                        requests: 0,
                        input_tokens: 0,
                        output_tokens: 0,
                        cache_read_tokens: 0,
                        cache_write_tokens: 0,
                    });
                metrics.requests = metrics.requests.saturating_add(1);
                let input = record.optional_integer("input_tokens")?.unwrap_or(0).max(0) as u64;
                let output = record
                    .optional_integer("output_tokens")?
                    .unwrap_or(0)
                    .max(0) as u64;
                let read = record
                    .optional_integer("cached_tokens")?
                    .unwrap_or(0)
                    .max(0) as u64;
                let cache_input_total = record
                    .optional_integer("cache_input_tokens")?
                    .unwrap_or(input as i64)
                    .max(0) as u64;
                metrics.input_tokens = metrics.input_tokens.saturating_add(input);
                metrics.output_tokens = metrics.output_tokens.saturating_add(output);
                metrics.cache_read_tokens = metrics.cache_read_tokens.saturating_add(read);
                metrics.cache_write_tokens = metrics
                    .cache_write_tokens
                    .saturating_add(cache_input_total.saturating_sub(input).saturating_sub(read));
            }
            if page_len < limit {
                break;
            }
        }
        if scanned >= MAX_PER_KEY_METRIC_SCAN {
            truncated = true;
        }
        let mut result = models.into_values().collect::<Vec<_>>();
        result.sort_by(|a, b| {
            b.requests
                .cmp(&a.requests)
                .then_with(|| a.model.cmp(&b.model))
        });
        Ok(ApiKeyModelMetricsResult {
            rows: result,
            truncated,
        })
    })
    .await
}

#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct ApiKeyHistoryMetrics {
    pub(crate) requests: u64,
    pub(crate) successes: u64,
    pub(crate) failures: u64,
    pub(crate) input_tokens: u64,
    pub(crate) output_tokens: u64,
    pub(crate) cached_tokens: u64,
    pub(crate) cache_write_tokens: u64,
    pub(crate) latency_ms: u64,
    pub(crate) known_cost_micro_usd: u64,
    pub(crate) cost_events: u64,
    pub(crate) missing_cost_events: u64,
    /// True when this key's scan stopped at the per-key bound before the
    /// window cutoff, so the totals above understate the window.
    pub(crate) truncated: bool,
}

impl ApiKeyHistoryMetrics {
    fn add(&mut self, row: &Record) -> Result<(), StorageError> {
        let status = row.integer("status")?;
        self.requests = self.requests.saturating_add(1);
        if (200..300).contains(&status) {
            self.successes = self.successes.saturating_add(1);
        } else {
            self.failures = self.failures.saturating_add(1);
        }
        self.input_tokens = self
            .input_tokens
            .saturating_add(row.optional_integer("input_tokens")?.unwrap_or(0).max(0) as u64);
        self.output_tokens = self
            .output_tokens
            .saturating_add(row.optional_integer("output_tokens")?.unwrap_or(0).max(0) as u64);
        self.cached_tokens = self
            .cached_tokens
            .saturating_add(row.optional_integer("cached_tokens")?.unwrap_or(0).max(0) as u64);
        let input = row.optional_integer("input_tokens")?.unwrap_or(0).max(0) as u64;
        let read = row.optional_integer("cached_tokens")?.unwrap_or(0).max(0) as u64;
        let cache_total = row
            .optional_integer("cache_input_tokens")?
            .unwrap_or(input as i64)
            .max(0) as u64;
        self.cache_write_tokens = self
            .cache_write_tokens
            .saturating_add(cache_total.saturating_sub(input).saturating_sub(read));
        self.latency_ms = self
            .latency_ms
            .saturating_add(row.integer("duration_ms")?.max(0) as u64);
        match row.optional_integer("cost_micro_usd")? {
            Some(cost) if cost >= 0 => {
                self.known_cost_micro_usd = self.known_cost_micro_usd.saturating_add(cost as u64);
                self.cost_events = self.cost_events.saturating_add(1);
            }
            _ => self.missing_cost_events = self.missing_cost_events.saturating_add(1),
        }
        Ok(())
    }

    pub(crate) fn reported_cost_micro_usd(&self) -> u64 {
        self.known_cost_micro_usd
    }
}

pub(crate) async fn api_key_history_metrics(
    db: &Database,
    api_key_ids: &[String],
    window_minutes: i64,
) -> Result<HashMap<String, ApiKeyHistoryMetrics>, StorageError> {
    const MAX_KEYS: usize = 50;
    if api_key_ids.is_empty() {
        return Ok(HashMap::new());
    }
    if api_key_ids.len() > MAX_KEYS {
        return Err(StorageError::Invalid(
            "API key metrics page exceeds 50 keys".to_owned(),
        ));
    }
    let mut requested = HashSet::with_capacity(api_key_ids.len());
    for id in api_key_ids {
        validate_api_key_dimension_id(id)?;
        requested.insert(id.clone());
    }
    let cutoff = history_cutoff(window_minutes);
    // Compute every prefix up front so a malformed id fails before any
    // scan starts, then walk each key's own index inside one read txn.
    let mut prefixes = Vec::with_capacity(requested.len());
    for id in &requested {
        prefixes.push((id.clone(), db::request_log_api_key_index_prefix(id)?));
    }
    let mut result = requested
        .iter()
        .map(|id| (id.clone(), ApiKeyHistoryMetrics::default()))
        .collect::<HashMap<_, _>>();
    db.read(move |transaction| {
        for (key_id, prefix) in &prefixes {
            accumulate_key(transaction, key_id, prefix, cutoff, &mut result)?;
        }
        Ok(result)
    })
    .await
}

fn accumulate_key(
    transaction: &crate::infra::storage::ReadTxn<'_, '_>,
    key_id: &str,
    prefix: &str,
    cutoff: i64,
    result: &mut HashMap<String, ApiKeyHistoryMetrics>,
) -> Result<(), StorageError> {
    let metrics = match result.get_mut(key_id) {
        Some(metrics) => metrics,
        None => return Ok(()),
    };
    let mut after = None::<String>;
    let mut scanned = 0_usize;
    'scan: while scanned < MAX_PER_KEY_METRIC_SCAN {
        let limit = (MAX_PER_KEY_METRIC_SCAN - scanned).min(METRIC_SCAN_PAGE);
        let page = transaction.request_log_index_reverse_page(prefix, after.as_deref(), limit)?;
        if page.is_empty() {
            break;
        }
        let page_len = page.len();
        for (index_key, log_id) in page {
            scanned = scanned.saturating_add(1);
            let created_at = index_created_at(&index_key, prefix)?;
            let seconds = db::parse_utc_timestamp(created_at)
                .map(|value| i64::try_from(value).unwrap_or(i64::MAX))
                .ok_or_else(|| {
                    StorageError::Invalid("request log time index is malformed".to_owned())
                })?;
            if seconds < cutoff {
                break 'scan;
            }
            after = Some(index_key);
            let Some(row) = transaction.request_log_record(&log_id)? else {
                return Err(StorageError::Invalid(
                    "request log index points to a missing record".to_owned(),
                ));
            };
            if row.optional_text("api_key_id")? != Some(key_id) {
                continue;
            }
            metrics.add(&row)?;
        }
        if page_len < limit {
            break;
        }
    }
    if scanned >= MAX_PER_KEY_METRIC_SCAN {
        metrics.truncated = true;
    }
    Ok(())
}

#[cfg(test)]
#[path = "api_key_metrics/tests.rs"]
mod tests;
