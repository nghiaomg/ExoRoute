use crate::state::clock::shared_now_instant;
use crate::{
    infra::db,
    infra::storage::{Database, Field, Record, StorageError, Table, validate_key},
    state::RequestLogRecord,
};
use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};
use tokio::sync::{Mutex as AsyncMutex, mpsc, oneshot};

mod aggregate;
mod analytics;
pub(crate) mod api_key_metrics;
pub(crate) mod history;
mod maintenance;
mod persistence;
mod queries;
mod retention;
mod store;
mod windows;
pub(crate) use api_key_metrics::{api_key_history_metrics, api_key_model_metrics};
pub(crate) use queries::{
    api_key_statistics_snapshot, api_key_summaries_snapshot, provider_usage_meter_snapshot,
    statistics_snapshot,
};
pub(crate) use retention::{cursor_record, expire_provider_usage, expire_statistics};
use store::{persist_batch, provider_usage_counts, valid_provider_credential_id};
pub(crate) use windows::{
    add_aggregate, add_counts, api_key_model_dimension_id, cache_ratio_percent, counts_record,
    minute_key, record_counts, top_index_key, update_window_counts, window_key,
};

use aggregate::*;
use persistence::telemetry_writer;

pub const STATISTICS_RANGES: [(i64, &str); 3] =
    [(24 * 60, "1d"), (7 * 24 * 60, "7d"), (30 * 24 * 60, "30d")];

const TELEMETRY_QUEUE_CAPACITY: usize = 65_536;
const TELEMETRY_BATCH_SIZE: usize = 256;
const TELEMETRY_FLUSH_INTERVAL: Duration = Duration::from_millis(15);
const STATISTICS_MAINTENANCE_INTERVAL: Duration = Duration::from_secs(5);
const MAX_EXPIRY_ROWS_PER_RANGE: usize = 512;
const MINUTE_RETENTION: i64 = 31 * 24 * 60;
const PROVIDER_METER_RETENTION_MINUTES: i64 = 30 * 24 * 60;
const MAX_PROVIDER_METER_READ_ROWS: usize = PROVIDER_METER_RETENTION_MINUTES as usize + 1;
const MAX_PROVIDER_METER_EXPIRY_ROWS: usize = 2_048;
const STATISTICS_TOP_PREFIX: &str = "top/";

/// Interactive flush budget for callers that are not racing a process exit
/// (admin export/import, manual save). It only bounds a stuck writer.
const FLUSH_TIMEOUT: Duration = Duration::from_secs(10);

/// Headroom carved out of a caller's shutdown budget before the flush starts.
/// The flush's own timeout must fire first, so a stuck writer is reported with
/// a useful diagnostic instead of being cancelled by the caller's outer
/// deadline, which can only say that the whole shutdown timed out.
const SHUTDOWN_FLUSH_HEADROOM: Duration = Duration::from_millis(500);

#[derive(Clone)]
pub struct Telemetry {
    sender: mpsc::Sender<TelemetryMessage>,
    counters: Arc<DropCounters>,
    drop_state_lock: Arc<AsyncMutex<()>>,
    db: Database,
}

#[derive(Default)]
pub struct DropCounters {
    request_logs: AtomicU64,
    api_key_usage: AtomicU64,
    provider_usage: AtomicU64,
    statistics: AtomicU64,
    total: AtomicU64,
    persisted_this_process: AtomicU64,
    persisted_provider_usage_this_process: AtomicU64,
}

impl DropCounters {
    pub fn request_logs(&self) -> u64 {
        self.request_logs.load(Ordering::Relaxed)
    }

    pub fn api_key_usage(&self) -> u64 {
        self.api_key_usage.load(Ordering::Relaxed)
    }

    pub fn provider_usage(&self) -> u64 {
        self.provider_usage.load(Ordering::Relaxed)
    }

    pub fn total(&self) -> u64 {
        self.total.load(Ordering::Relaxed)
    }

    pub fn unpersisted_total(&self) -> u64 {
        self.total()
            .saturating_sub(self.persisted_this_process.load(Ordering::Relaxed))
    }
}

#[derive(Clone)]
pub struct RequestAnalytics {
    inner: Arc<RequestAnalyticsInner>,
}

struct RequestAnalyticsInner {
    telemetry: Telemetry,
    api_key_id: String,
    started: Instant,
    requested_model: Mutex<Option<String>>,
    input_tokens: AtomicI64,
    output_tokens: AtomicI64,
    cached_tokens: AtomicI64,
    cache_input_tokens: AtomicI64,
    /// Milliseconds to the first translated output frame, or `0` while the
    /// request has produced no output yet. Zero is the "not measured" marker;
    /// a real measurement is clamped to at least `1`.
    first_output_ms: AtomicI64,
    finished: AtomicBool,
    deferred: AtomicBool,
}

pub struct AnalyticsCompletionGuard {
    analytics: RequestAnalytics,
    finished: bool,
}

#[derive(Clone, Copy)]
enum DropKind {
    RequestLog,
    ApiKeyUsage,
    ProviderUsage,
    Statistics,
}

enum TelemetryMessage {
    RequestLog(Box<RequestLogRecord>),
    ApiKeyUsage(String),
    ProviderUsage(ProviderUsageEvent),
    Statistics(StatisticsEvent),
    FlushHistory(oneshot::Sender<Result<(), String>>),
    ClearHistory(oneshot::Sender<Result<i64, String>>),
}

struct ProviderUsageEvent {
    credential_id: String,
    minute: i64,
    cost_micro_usd: Option<i64>,
    input_tokens: Option<i64>,
    output_tokens: Option<i64>,
}

impl Telemetry {
    pub fn new(db: Database) -> Self {
        let (sender, receiver) = mpsc::channel(TELEMETRY_QUEUE_CAPACITY);
        let counters = Arc::new(DropCounters::default());
        let drop_state_lock = Arc::new(AsyncMutex::new(()));
        tokio::spawn(telemetry_writer(
            db.clone(),
            receiver,
            counters.clone(),
            drop_state_lock.clone(),
        ));
        Self {
            sender,
            counters,
            drop_state_lock,
            db,
        }
    }

    pub fn drop_counters(&self) -> Arc<DropCounters> {
        self.counters.clone()
    }

    pub fn is_closed(&self) -> bool {
        self.sender.is_closed()
    }

    pub fn start_request(&self, api_key_id: String) -> RequestAnalytics {
        RequestAnalytics {
            inner: Arc::new(RequestAnalyticsInner {
                telemetry: self.clone(),
                api_key_id,
                started: shared_now_instant(),
                requested_model: Mutex::new(None),
                input_tokens: AtomicI64::new(0),
                output_tokens: AtomicI64::new(0),
                cached_tokens: AtomicI64::new(0),
                cache_input_tokens: AtomicI64::new(0),
                first_output_ms: AtomicI64::new(0),
                finished: AtomicBool::new(false),
                deferred: AtomicBool::new(false),
            }),
        }
    }

    pub fn enqueue_request_log(&self, record: RequestLogRecord) {
        self.enqueue(
            TelemetryMessage::RequestLog(Box::new(record)),
            DropKind::RequestLog,
        );
    }

    pub fn record_api_key_usage(&self, api_key_id: String) {
        self.enqueue(
            TelemetryMessage::ApiKeyUsage(api_key_id),
            DropKind::ApiKeyUsage,
        );
    }

    /// Enqueues one bounded local-cost event. The event contains no secret and
    /// is deliberately separate from request-history logging so a dropped log
    /// cannot hide provider spend from the meter.
    pub fn record_provider_usage(
        &self,
        credential_id: String,
        cost_micro_usd: Option<i64>,
        input_tokens: Option<i64>,
        output_tokens: Option<i64>,
    ) {
        let credential_id = credential_id.trim();
        if !valid_provider_credential_id(credential_id) {
            self.note_drop(DropKind::ProviderUsage);
            return;
        }
        let cost_micro_usd = cost_micro_usd.filter(|value| *value >= 0);
        let input_tokens = input_tokens.filter(|value| *value >= 0);
        let output_tokens = output_tokens.filter(|value| *value >= 0);
        self.enqueue(
            TelemetryMessage::ProviderUsage(ProviderUsageEvent {
                credential_id: credential_id.to_owned(),
                minute: unix_minute(),
                cost_micro_usd,
                input_tokens,
                output_tokens,
            }),
            DropKind::ProviderUsage,
        );
    }

    pub async fn clear_request_history(&self) -> Result<i64, String> {
        let (sender, receiver) = oneshot::channel();
        self.sender
            .send(TelemetryMessage::ClearHistory(sender))
            .await
            .map_err(|_| "The telemetry writer is unavailable.".to_owned())?;
        receiver.await.map_err(|_| {
            "The telemetry writer stopped before clearing request history.".to_owned()
        })?
    }

    pub async fn flush(&self) -> Result<(), String> {
        self.flush_within(FLUSH_TIMEOUT).await
    }

    /// Ask the writer to persist everything queued, waiting at most `budget`.
    async fn flush_within(&self, budget: Duration) -> Result<(), String> {
        tokio::time::timeout(budget, async {
            let (sender, receiver) = oneshot::channel();
            self.sender
                .send(TelemetryMessage::FlushHistory(sender))
                .await
                .map_err(|_| "The telemetry writer is unavailable.".to_owned())?;
            receiver.await.map_err(|_| {
                "The telemetry writer stopped before saving request history.".to_owned()
            })?
        })
        .await
        .map_err(|_| "Saving request history timed out.".to_owned())?
    }

    /// Drain the writer before the process exits, spending at most `budget` in
    /// total. The writer receives `budget` minus [`SHUTDOWN_FLUSH_HEADROOM`],
    /// so a stuck writer is reported by the flush's own timeout rather than
    /// silently cancelled by an outer timer.
    pub async fn shutdown(&self, budget: Duration) -> Result<(), String> {
        const SHUTDOWN_POLICY: &str =
            "bounded drain, oldest queued events may be dropped on timeout or writer failure";
        self.flush_within(budget.saturating_sub(SHUTDOWN_FLUSH_HEADROOM))
            .await
            .map_err(|error| format!("{error} ({SHUTDOWN_POLICY})."))
    }

    /// Flushes with the caller's own bounded budget. Used by the budget
    /// guard release task, which must confirm commit before freeing the
    /// per-key lock.
    pub(crate) async fn flush_within_budget(&self, budget: Duration) -> Result<(), String> {
        self.flush_within(budget).await
    }

    /// Stamps the durable fail-closed marker on one API key after its cost
    /// commit could not be confirmed. `api_key_lifetime_spent` then returns
    /// `None` (the gate answers 503) until the startup reconciliation pass
    /// re-derives the total and clears the marker.
    pub(crate) async fn mark_budget_commit_failed(&self, key_id: &str) {
        // The marker write is independent of the (possibly stuck) telemetry
        // queue: go straight to LMDB through the same handle the writer
        // uses, so a dead writer cannot also block the fail-closed stamp.
        let db = self.db.clone();
        let key_id = key_id.to_owned();
        let closure_key_id = key_id.clone();
        if let Err(error) = db
            .write(move |transaction| {
                let Some(mut record) =
                    transaction.get::<Record>(Table::ApiKeys, &closure_key_id)?
                else {
                    return Ok(());
                };
                record.insert(
                    db::fields::api_key_fields::SPENT_COST_COMMIT_FAILED,
                    Field::Bool(true),
                );
                transaction.put(Table::ApiKeys, &closure_key_id, &record)
            })
            .await
        {
            tracing::error!(%error, %key_id, "could not stamp the budget commit-failed marker");
        }
    }

    fn enqueue(&self, message: TelemetryMessage, kind: DropKind) {
        if self.sender.try_send(message).is_err() {
            self.note_drop(kind);
        }
    }

    /// Counts one event the bounded queue could not accept.
    ///
    /// The writer is deliberately not woken here. Waking it per drop made every
    /// dropped event cost the writer a counter transaction, so the writer spent
    /// its time recording losses instead of draining the queue and the loss rate
    /// fed itself. The counters are published by the writer's 100 ms flush tick
    /// and 5 s maintenance tick, and readers add the in-memory delta that has not
    /// been written yet, so the reported total stays exact without the wakeup.
    fn note_drop(&self, kind: DropKind) {
        let counter = match kind {
            DropKind::RequestLog => &self.counters.request_logs,
            DropKind::ApiKeyUsage => &self.counters.api_key_usage,
            DropKind::ProviderUsage => &self.counters.provider_usage,
            DropKind::Statistics => &self.counters.statistics,
        };
        increment_saturating(counter);
        increment_saturating(&self.counters.total);
    }
}

pub(super) fn increment_saturating(counter: &AtomicU64) -> u64 {
    let mut current = counter.load(Ordering::Relaxed);
    loop {
        let next = current.saturating_add(1);
        match counter.compare_exchange_weak(current, next, Ordering::Relaxed, Ordering::Relaxed) {
            Ok(_) => return next,
            Err(observed) => current = observed,
        }
    }
}

pub(super) fn unix_minute() -> i64 {
    crate::support::time::unix_minutes()
}

pub(super) fn unix_seconds() -> i64 {
    crate::support::time::unix_seconds()
}

#[cfg(test)]
mod tests;
