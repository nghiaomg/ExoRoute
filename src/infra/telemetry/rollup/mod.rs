//! Request-history rollups.
//!
//! Each request-history row adds its contribution to rolling aggregates for
//! provider, status, latency bucket, model, route, API key and spend. Statistics
//! views read those aggregates with bounded prefix scans, so they no longer
//! decode request logs on every read.
//!
//! A row's contribution is attributed to the minute of its last write, stored in
//! `ROW_MINUTE_FIELD`. A rewrite removes the previous contribution before adding
//! the new one, so the attempts of one client request count once. Expiry removes
//! contributions from each window with the same cursor as the request counters.
//!
//! Rows written before rollups existed are added by a resumable rebuild in small
//! write transactions. Until it finishes, `rollup_ready` is false and readers
//! flag their breakdowns as incomplete.

mod read;
mod write;

pub(crate) use read::*;
pub(crate) use write::*;

use super::aggregate::Counts;
use super::api_key_metrics::validate_api_key_dimension_id;
use super::history::{latency_bucket, non_negative_log_value};
use crate::infra::storage::{Record, StorageError};

/// Record field holding the minute a row's contribution was last attributed to.
/// Rows without it predate the rollups and are added by the rebuild.
pub(crate) const ROW_MINUTE_FIELD: &str = "rollup_minute";

/// Dimension kinds. Kind 4 is the expiry cursor's end marker and is never a
/// dimension, so every dimension sorts after it within one minute.
pub(crate) const KIND_ROWS: i64 = 5;
pub(crate) const KIND_PROVIDER: i64 = 6;
pub(crate) const KIND_STATUS: i64 = 7;
pub(crate) const KIND_LATENCY: i64 = 8;
pub(crate) const KIND_MODEL_PROVIDER: i64 = 9;
pub(crate) const KIND_ROUTE: i64 = 10;
pub(crate) const KIND_API_KEY_ROWS: i64 = 11;
pub(crate) const KIND_API_KEY_PROVIDER: i64 = 12;
pub(crate) const KIND_API_KEY_STATUS: i64 = 13;
pub(crate) const KIND_API_KEY_LATENCY: i64 = 14;
pub(crate) const KIND_API_KEY_MODEL_PROVIDER: i64 = 15;
pub(crate) const KIND_API_KEY_ROUTE: i64 = 16;
/// Largest dimension kind a stored minute key may carry.
pub(crate) const KIND_MAX: i64 = 16;

/// Key of one minute of a series dimension in `UsageSeriesMinutes`. The
/// dimension comes first, so one dimension's minutes are one contiguous range
/// and reads never visit other dimensions.
pub(crate) fn series_key(minute: i64, kind: i64, id: &str) -> String {
    format!("{kind:02}/{id}/{minute:020}")
}

/// Prefix of every minute of one series dimension in `UsageSeriesMinutes`.
pub(crate) fn series_prefix(kind: i64, id: &str) -> String {
    format!("{kind:02}/{id}/")
}

/// Latency buckets in the rollups: the histogram bounds plus the open tail.
pub(crate) const LATENCY_BUCKETS: usize = 8;
/// Longest model, route or provider text a rollup key carries. Keeps every
/// composed key well below the storage key limit.
const MAX_ROLLUP_TEXT_CHARS: usize = 200;
const MAX_PROVIDER_ID_BYTES: usize = 128;

/// One request-history row's facts, read back from its stored record. Both the
/// write path and the rebuild derive contributions from this one decoding, so
/// a rewrite can subtract exactly what the earlier write added.
pub(crate) struct RowFacts {
    api_key_id: Option<String>,
    provider_id: String,
    model: String,
    route: Option<String>,
    status: i64,
    duration_ms: i64,
    input_tokens: i64,
    output_tokens: i64,
    cached_tokens: i64,
    cache_input_tokens: i64,
    cost_micro_usd: Option<i64>,
}

/// One dimension an entry contributes to. `series` marks the dimensions whose
/// per-minute values the statistics and series charts read.
pub(crate) struct Contribution {
    pub(crate) kind: i64,
    pub(crate) id: String,
    pub(crate) counts: Counts,
    pub(crate) series: bool,
}

/// Token figures of one request as rollups and traffic count them. Cached
/// tokens are bounded by the cache-input figure, which is never below the input.
#[derive(Clone, Copy)]
pub(crate) struct TokenFigures {
    pub(crate) input: i64,
    pub(crate) output: i64,
    pub(crate) cached: i64,
    pub(crate) cache_input: i64,
}

impl TokenFigures {
    pub(crate) fn read(record: &Record) -> Result<Self, StorageError> {
        let input = non_negative_log_value(record, "input_tokens")?;
        let cache_input = non_negative_log_value(record, "cache_input_tokens")?.max(input);
        Ok(Self {
            input,
            output: non_negative_log_value(record, "output_tokens")?,
            cached: non_negative_log_value(record, "cached_tokens")?.min(cache_input),
            cache_input,
        })
    }

    /// Input, output and cached tokens together, the total traffic charts show.
    pub(crate) fn total(self) -> i64 {
        self.input
            .saturating_add(self.output)
            .saturating_add(self.cached)
    }
}

impl RowFacts {
    pub(crate) fn from_record(record: &Record) -> Result<Self, StorageError> {
        let tokens = TokenFigures::read(record)?;
        let provider_id = record.optional_text("provider_id")?.unwrap_or_default();
        if provider_id.len() > MAX_PROVIDER_ID_BYTES || provider_id.contains('/') {
            return Err(StorageError::Invalid(
                "request log provider ID is invalid for statistics".to_owned(),
            ));
        }
        let api_key_id = record
            .optional_text("api_key_id")?
            .filter(|id| validate_api_key_dimension_id(id).is_ok())
            .map(str::to_owned);
        let route = record
            .optional_text("route_id")?
            .filter(|id| !id.is_empty())
            .or(record
                .optional_text("route_alias")?
                .filter(|alias| !alias.is_empty()))
            .map(bounded_text);
        Ok(Self {
            api_key_id,
            provider_id: provider_id.to_owned(),
            model: bounded_text(record.text("model")?),
            route,
            status: record.integer("status")?,
            duration_ms: non_negative_log_value(record, "duration_ms")?,
            input_tokens: tokens.input,
            output_tokens: tokens.output,
            cached_tokens: tokens.cached,
            cache_input_tokens: tokens.cache_input,
            cost_micro_usd: record
                .optional_integer("cost_micro_usd")?
                .filter(|value| *value >= 0),
        })
    }

    fn counts(&self) -> Counts {
        let succeeded = (200..300).contains(&self.status);
        Counts {
            requests: 1,
            succeeded: i64::from(succeeded),
            failed: i64::from(!succeeded),
            duration_ms: self.duration_ms,
            input_tokens: self.input_tokens,
            output_tokens: self.output_tokens,
            cached_tokens: self.cached_tokens,
            cache_input_tokens: self.cache_input_tokens,
            first_output_ms: 0,
            first_output_events: 0,
            cost_micro_usd: self.cost_micro_usd.unwrap_or(0),
            cost_events: i64::from(self.cost_micro_usd.is_some()),
        }
    }

    pub(crate) fn contributions(&self) -> Vec<Contribution> {
        let counts = self.counts();
        let provider = self.provider_id.as_str();
        let status = self.status.to_string();
        let bucket = format!("{:02}", latency_bucket(self.duration_ms));
        let mut out = Vec::with_capacity(12);
        let mut push = |kind: i64, id: String, series: bool| {
            out.push(Contribution {
                kind,
                id,
                counts,
                series,
            });
        };
        push(KIND_ROWS, String::new(), true);
        push(KIND_PROVIDER, provider.to_owned(), false);
        push(KIND_STATUS, status.clone(), false);
        push(KIND_LATENCY, bucket.clone(), false);
        if !self.model.is_empty() {
            push(
                KIND_MODEL_PROVIDER,
                format!("{provider}/{}", self.model),
                false,
            );
        }
        if let Some(route) = &self.route {
            push(KIND_ROUTE, route.clone(), false);
        }
        if let Some(key) = &self.api_key_id {
            push(KIND_API_KEY_ROWS, key.clone(), true);
            push(KIND_API_KEY_PROVIDER, format!("{key}/{provider}"), false);
            push(KIND_API_KEY_STATUS, format!("{key}/{status}"), false);
            push(KIND_API_KEY_LATENCY, format!("{key}/{bucket}"), false);
            if !self.model.is_empty() {
                push(
                    KIND_API_KEY_MODEL_PROVIDER,
                    format!("{key}/{provider}/{}", self.model),
                    false,
                );
            }
            if let Some(route) = &self.route {
                push(KIND_API_KEY_ROUTE, format!("{key}/{route}"), false);
            }
        }
        out
    }
}

fn bounded_text(value: &str) -> String {
    value.chars().take(MAX_ROLLUP_TEXT_CHARS).collect()
}
