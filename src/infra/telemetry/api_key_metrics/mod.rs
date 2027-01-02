//! Per-key request-history aggregations for API-key administration.

use super::aggregate::Counts;
use super::history::history_cutoff;
use super::rollup::{api_key_window_totals, rollups_ready};
use crate::infra::{
    db,
    storage::{Database, Record, StorageError, Table},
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

/// Request-history summary for one page of gateway API keys. One reverse
/// indexed pass gathers per-key requests, successes, latency, tokens and spend;
/// this avoids the previous per-row full history scan in the admin key list.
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

/// Single reverse-index pass for an API key's per-model token/cache breakdown.
pub(crate) async fn api_key_model_metrics(
    db: &Database,
    api_key_id: &str,
    window_minutes: i64,
) -> Result<Vec<ApiKeyModelMetrics>, StorageError> {
    validate_api_key_dimension_id(api_key_id)?;
    let key_id = api_key_id.to_owned();
    let cutoff = history_cutoff(window_minutes);
    db.read(move |transaction| {
        let mut after = None::<String>;
        let mut scanned = 0_usize;
        let mut models = HashMap::<(String, Option<String>), ApiKeyModelMetrics>::new();
        while scanned < super::history::MAX_HISTORY_SCAN_ROWS {
            let limit = (super::history::MAX_HISTORY_SCAN_ROWS - scanned).min(256);
            let page = transaction.scan_prefix_reverse_after::<String>(
                Table::RequestLogIndex,
                db::REQUEST_LOG_INDEX_PREFIX,
                after.as_deref(),
                limit,
            )?;
            if page.is_empty() {
                break;
            }
            let page_len = page.len();
            for (index_key, log_id) in page {
                scanned = scanned.saturating_add(1);
                let created_at = index_key
                    .strip_prefix(db::REQUEST_LOG_INDEX_PREFIX)
                    .and_then(|suffix| suffix.split_once('/'))
                    .map(|(timestamp, _)| timestamp)
                    .ok_or_else(|| {
                        StorageError::Invalid("request log time index is malformed".to_owned())
                    })?;
                let seconds = crate::support::calendar::parse_utc_timestamp(created_at)
                    .map(|value| i64::try_from(value).unwrap_or(i64::MAX))
                    .ok_or_else(|| {
                        StorageError::Invalid("request log time index is malformed".to_owned())
                    })?;
                if seconds < cutoff {
                    break;
                }
                after = Some(index_key);
                let Some(record) = transaction.get::<Record>(Table::RequestLogs, &log_id)? else {
                    return Err(StorageError::Invalid(
                        "request log index points to a missing record".to_owned(),
                    ));
                };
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
        let mut result = models.into_values().collect::<Vec<_>>();
        result.sort_by(|a, b| {
            b.requests
                .cmp(&a.requests)
                .then_with(|| a.model.cmp(&b.model))
        });
        Ok(result)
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
}

impl ApiKeyHistoryMetrics {
    fn from_counts(counts: &Counts) -> Self {
        let clamp = |value: i64| value.max(0) as u64;
        let requests = clamp(counts.requests);
        let input = clamp(counts.input_tokens);
        let cached = clamp(counts.cached_tokens);
        let cache_total = clamp(counts.cache_input_tokens);
        let cost_events = clamp(counts.cost_events);
        Self {
            requests,
            successes: clamp(counts.succeeded),
            failures: clamp(counts.failed),
            input_tokens: input,
            output_tokens: clamp(counts.output_tokens),
            cached_tokens: cached,
            cache_write_tokens: cache_total.saturating_sub(input).saturating_sub(cached),
            latency_ms: clamp(counts.duration_ms),
            known_cost_micro_usd: clamp(counts.cost_micro_usd),
            cost_events,
            missing_cost_events: requests.saturating_sub(cost_events),
        }
    }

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
    let rollup_ids = api_key_ids.to_vec();
    let rolled = db
        .read(move |transaction| {
            if !rollups_ready(transaction)? {
                return Ok(None);
            }
            let mut result = HashMap::with_capacity(rollup_ids.len());
            for id in &rollup_ids {
                let counts = api_key_window_totals(transaction, id, window_minutes)?;
                result.insert(id.clone(), ApiKeyHistoryMetrics::from_counts(&counts));
            }
            Ok(Some(result))
        })
        .await?;
    if let Some(metrics) = rolled {
        return Ok(metrics);
    }
    let cutoff = history_cutoff(window_minutes);
    db.read(move |transaction| {
        let mut after = None::<String>;
        let mut scanned = 0_usize;
        let mut result = requested
            .iter()
            .map(|id| (id.clone(), ApiKeyHistoryMetrics::default()))
            .collect::<HashMap<_, _>>();
        'scan: while scanned < super::history::MAX_HISTORY_SCAN_ROWS {
            let limit = (super::history::MAX_HISTORY_SCAN_ROWS - scanned).min(256);
            let page = transaction.scan_prefix_reverse_after::<String>(
                Table::RequestLogIndex,
                db::REQUEST_LOG_INDEX_PREFIX,
                after.as_deref(),
                limit,
            )?;
            if page.is_empty() {
                break;
            }
            let page_len = page.len();
            for (index_key, id) in page {
                scanned = scanned.saturating_add(1);
                let created_at = index_key
                    .strip_prefix(db::REQUEST_LOG_INDEX_PREFIX)
                    .and_then(|suffix| suffix.split_once('/'))
                    .map(|(timestamp, _)| timestamp)
                    .ok_or_else(|| {
                        StorageError::Invalid("request log time index is malformed".to_owned())
                    })?;
                let seconds = crate::support::calendar::parse_utc_timestamp(created_at)
                    .map(|value| i64::try_from(value).unwrap_or(i64::MAX))
                    .ok_or_else(|| {
                        StorageError::Invalid("request log time index is malformed".to_owned())
                    })?;
                if seconds < cutoff {
                    break 'scan;
                }
                after = Some(index_key);
                let row = transaction
                    .get::<Record>(Table::RequestLogs, &id)?
                    .ok_or_else(|| {
                        StorageError::Invalid(
                            "request log index points to a missing record".to_owned(),
                        )
                    })?;
                let Some(key_id) = row.optional_text("api_key_id")? else {
                    continue;
                };
                if let Some(metrics) = result.get_mut(key_id) {
                    metrics.add(&row)?;
                }
            }
            if page_len < limit {
                break;
            }
        }
        Ok(result)
    })
    .await
}

#[cfg(test)]
#[path = "tests.rs"]
mod tests;
