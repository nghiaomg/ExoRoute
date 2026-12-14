//! Stream-run record storage: creation with retention, event journal
//! append/replay reads, completion, and bounded cleanup helpers.

use super::replay_reads::{
    remove_stream_run, stream_event_key, stream_run_api_key_index_key, truncate_error,
};
use crate::{
    config::UpstreamSettings,
    infra::db::{
        add_stream_retained_bytes, deduct_stream_retained_bytes,
        fields::{stream_event_fields as ef, stream_run_fields as sf},
        set_stream_retained_bytes, stream_retained_bytes,
        stream_store::{StreamRunStore, StreamRunStoreMut},
    },
    infra::storage::{Database, Field, Record, StorageError, WriteTxn},
    infra::telemetry::RequestAnalytics,
};
use bytes::Bytes;
use std::{sync::Arc, time::Duration};
use tokio::{
    sync::{mpsc, oneshot},
    task::JoinHandle,
};

/// Hard safety bound on the number of live runs. Pruning now runs *before*
/// this check so the bound is a backstop rather than a wedge.
const MAX_LIVE_RUNS: usize = 1_000;
const RUN_PAGE_SIZE: usize = 256;
const MAX_FINISHED_RUNS_TO_SORT: usize = 100_000;

/// Bounded continuity journal writer. A single bounded queue plus one flush
/// task coalesces appends from many concurrent stream workers into one
/// `RwTxn` per flush window instead of one fsynced transaction per SSE chunk.
pub(super) const JOURNAL_QUEUE_CAPACITY: usize = 1024;
pub(super) const JOURNAL_BATCH_SIZE: usize = 64;
pub(super) const JOURNAL_FLUSH_INTERVAL: Duration = Duration::from_millis(8);

/// The only upstream fields the journal needs. Keeping this small struct in
/// queued messages avoids copying the whole `UpstreamSettings` into every
/// batch entry.
#[derive(Clone, Copy)]
pub(super) struct ReplayLimits {
    bytes_per_run: usize,
    bytes_total: usize,
    events_per_run: i64,
}

impl From<UpstreamSettings> for ReplayLimits {
    fn from(value: UpstreamSettings) -> Self {
        Self {
            bytes_per_run: value.continuity_replay_bytes_per_run,
            bytes_total: value.continuity_replay_bytes_total,
            events_per_run: value.continuity_replay_events_per_run,
        }
    }
}

pub(in crate::gateway) struct BackgroundRequestSettings {
    /// `None` is reserved for stream continuity, which ends only on
    /// cancellation, shutdown, or a successful/terminal stream outcome.
    pub(in crate::gateway) request_timeout: Option<Duration>,
    pub(in crate::gateway) analytics: Option<RequestAnalytics>,
}

#[derive(Clone, Debug)]
pub(in crate::gateway) struct RunSnapshot {
    pub(in crate::gateway) status: String,
    pub(in crate::gateway) latest_sequence: i64,
    pub(in crate::gateway) retained_through: i64,
    pub(in crate::gateway) replay_complete: bool,
}

// ---------------------------------------------------------------------------
// Run creation and pruning
// ---------------------------------------------------------------------------

#[cfg(test)]
pub(in crate::gateway) async fn create_run(
    db: &Database,
    run_id: &str,
    api_key_id: &str,
) -> Result<(), StorageError> {
    create_run_with_settings(db, run_id, api_key_id, UpstreamSettings::default()).await
}

pub(in crate::gateway) async fn create_run_with_settings(
    db: &Database,
    run_id: &str,
    api_key_id: &str,
    upstream: UpstreamSettings,
) -> Result<(), StorageError> {
    let run_id = run_id.to_owned();
    let api_key_id = api_key_id.to_owned();
    let created_at = crate::infra::db::utc_timestamp_now()?;
    let cutoff = crate::infra::db::utc_timestamp_before(upstream.continuity_retention)?;
    let retained_runs = upstream.continuity_retained_runs;
    db.write(move |transaction| {
        // C-1: reclaim expired and excess finished runs BEFORE evaluating the
        // capacity bound. Previously the bound was checked first, which made
        // the pruning loop below unreachable once the table hit 1,000 rows.
        prune_expired_runs(transaction, &cutoff)?;
        prune_excess_finished_runs(transaction, retained_runs)?;
        let runs = transaction.stream_runs_page(MAX_LIVE_RUNS)?;
        if runs.len() >= MAX_LIVE_RUNS {
            return Err(StorageError::Busy);
        }
        // The counter is derived, but seed it on first use so every mutation
        // path can update it without a conditional.
        if transaction.stream_retained_bytes_counter()?.is_none() {
            set_stream_retained_bytes(transaction, 0)?;
        }
        let run = Record::new()
            .with(sf::ID, Field::Text(run_id.clone()))
            .with("api_key_id", Field::Text(api_key_id.clone()))
            .with(sf::STATUS, Field::Text("running".to_owned()))
            .with(sf::CREATED_AT, Field::Text(created_at.clone()))
            .with(sf::LATEST_SEQUENCE, Field::I64(0))
            .with(sf::RETAINED_THROUGH, Field::I64(0))
            .with(sf::RETAINED_BYTES, Field::I64(0))
            .with(sf::REPLAY_COMPLETE, Field::Bool(true))
            .with(sf::ERROR, Field::Null)
            .with(sf::FINISHED_AT, Field::Null);
        let api_key_index = stream_run_api_key_index_key(&api_key_id, &run_id)?;
        transaction.put_stream_run_if_absent(&run_id, &run)?;
        transaction.put_if_absent_stream_run_index(&api_key_index, &run_id)
    })
    .await
}

/// Deletes every run older than `cutoff`, in bounded pages. Running runs are
/// left for startup recovery so an in-flight stream is not cut short here.
fn prune_expired_runs(
    transaction: &mut WriteTxn<'_, '_>,
    cutoff: &str,
) -> Result<usize, StorageError> {
    let mut after = None;
    let mut removed = 0usize;
    loop {
        let page = transaction.stream_runs_after(after.as_deref(), RUN_PAGE_SIZE)?;
        if page.is_empty() {
            break;
        }
        let page_len = page.len();
        let mut expired = Vec::new();
        for (id, record) in page {
            after = Some(id.clone());
            let status = record.text(sf::STATUS)?;
            let created_at = record.text(sf::CREATED_AT)?;
            if status != "running" && created_at < cutoff {
                expired.push((id, record));
            }
        }
        for (id, record) in expired {
            remove_stream_run(transaction, &id, &record)?;
            removed += 1;
        }
        if page_len < RUN_PAGE_SIZE {
            break;
        }
    }
    Ok(removed)
}

/// Keeps only the newest `retained_runs` finished rows, deleting the rest.
/// Keys are not time-ordered, so the bounded page scans collect metadata and
/// a single sort decides which rows survive.
fn prune_excess_finished_runs(
    transaction: &mut WriteTxn<'_, '_>,
    retained_runs: usize,
) -> Result<usize, StorageError> {
    let mut finished = Vec::new();
    let mut after = None;
    loop {
        let page = transaction.stream_runs_after(after.as_deref(), RUN_PAGE_SIZE)?;
        if page.is_empty() || finished.len() >= MAX_FINISHED_RUNS_TO_SORT {
            break;
        }
        let page_len = page.len();
        for (id, record) in page {
            after = Some(id.clone());
            if record.text(sf::STATUS)? == "running" {
                continue;
            }
            finished.push((record.text(sf::CREATED_AT)?.to_owned(), id, record));
        }
        if page_len < RUN_PAGE_SIZE {
            break;
        }
    }
    if finished.len() <= retained_runs {
        return Ok(0);
    }
    finished.sort_by(|left, right| (&left.0, &left.1).cmp(&(&right.0, &right.1)));
    let excess = finished.len() - retained_runs;
    let mut removed = 0usize;
    for (_, id, record) in finished.into_iter().take(excess) {
        remove_stream_run(transaction, &id, &record)?;
        removed += 1;
    }
    Ok(removed)
}

// ---------------------------------------------------------------------------
// Run loading
// ---------------------------------------------------------------------------

#[cfg(test)]
pub(in crate::gateway) async fn load_run(
    db: &Database,
    run_id: &str,
    api_key_id: &str,
) -> Result<Option<RunSnapshot>, StorageError> {
    load_run_with_settings(db, run_id, api_key_id, UpstreamSettings::default()).await
}

pub(in crate::gateway) async fn load_run_with_settings(
    db: &Database,
    run_id: &str,
    api_key_id: &str,
    upstream: UpstreamSettings,
) -> Result<Option<RunSnapshot>, StorageError> {
    let run_id = run_id.to_owned();
    let api_key_id = api_key_id.to_owned();
    let cutoff = crate::infra::db::utc_timestamp_before(upstream.continuity_retention)?;
    db.read(move |transaction| {
        let Some(record) = transaction.stream_run(&run_id)? else {
            return Ok(None);
        };
        if record.text(sf::API_KEY_ID)? != api_key_id
            || record.text(sf::CREATED_AT)? < cutoff.as_str()
        {
            return Ok(None);
        }
        Ok(Some(RunSnapshot {
            status: record.text(sf::STATUS)?.to_owned(),
            latest_sequence: record.integer(sf::LATEST_SEQUENCE)?,
            retained_through: record.integer(sf::RETAINED_THROUGH)?,
            replay_complete: record.boolean(sf::REPLAY_COMPLETE)?,
        }))
    })
    .await
}

// ---------------------------------------------------------------------------
// Event appending (single-row primitives, shared by direct callers and the
// batch writer)
// ---------------------------------------------------------------------------

#[cfg(test)]
pub(in crate::gateway) async fn append_event(
    db: &Database,
    run_id: &str,
    payload: &Bytes,
) -> Result<i64, StorageError> {
    append_event_with_settings(db, run_id, payload, UpstreamSettings::default()).await
}

/// Direct single-chunk append. Production stream workers use
/// [`JournalBatch`] instead; this wrapper keeps the domain primitive available
/// to tests and one-off callers.
#[cfg(test)]
pub(in crate::gateway) async fn append_event_with_settings(
    db: &Database,
    run_id: &str,
    payload: &Bytes,
    upstream: UpstreamSettings,
) -> Result<i64, StorageError> {
    let run_id = run_id.to_owned();
    let payload = payload.clone();
    db.write(move |transaction| {
        append_event_in_txn(transaction, &run_id, &payload, ReplayLimits::from(upstream))
    })
    .await
}

/// P-1: computes the global byte budget from the `Meta` counter, never by
/// scanning `StreamRuns`. All counter updates happen in the caller's RwTxn.
pub(super) fn append_event_in_txn(
    transaction: &mut WriteTxn<'_, '_>,
    run_id: &str,
    payload: &[u8],
    upstream: ReplayLimits,
) -> Result<i64, StorageError> {
    let payload_size = payload.len();
    let mut run = transaction
        .stream_run(run_id)?
        .ok_or(StorageError::NotFound)?;
    if run.text(sf::STATUS)? != "running" {
        return Err(StorageError::NotFound);
    }
    let latest_sequence = run.integer(sf::LATEST_SEQUENCE)?;
    let sequence = latest_sequence.checked_add(1).ok_or_else(|| {
        StorageError::Invalid("stream event sequence exceeded the supported range".to_owned())
    })?;
    let retained_bytes = usize::try_from(run.integer(sf::RETAINED_BYTES)?)
        .map_err(|_| StorageError::Invalid("stream retained-byte count is invalid".to_owned()))?;
    let replay_complete = run.boolean(sf::REPLAY_COMPLETE)?;
    let global_retained = stream_retained_bytes(transaction)?;
    let fits_run = retained_bytes
        .checked_add(payload_size)
        .is_some_and(|next| next <= upstream.bytes_per_run);
    let fits_total = usize::try_from(global_retained)
        .unwrap_or(usize::MAX)
        .checked_add(payload_size)
        .is_some_and(|next| next <= upstream.bytes_total);
    let retain = replay_complete
        && sequence <= upstream.events_per_run
        && payload_size <= upstream.bytes_per_run
        && fits_run
        && fits_total;
    run.insert(sf::LATEST_SEQUENCE, Field::I64(sequence));
    if retain {
        let key = stream_event_key(run_id, sequence)?;
        let event = Record::new()
            .with(ef::SEQUENCE, Field::I64(sequence))
            .with(ef::PAYLOAD, Field::Bytes(payload.to_vec()));
        transaction.put_stream_event_if_absent(&key, &event)?;
        let added = i64::try_from(payload_size).map_err(|_| {
            StorageError::Invalid("stream event payload size overflowed".to_owned())
        })?;
        add_stream_retained_bytes(transaction, added)?;
        run.insert(sf::RETAINED_THROUGH, Field::I64(sequence));
        run.insert(
            "retained_bytes",
            Field::I64(
                i64::try_from(retained_bytes.saturating_add(payload_size)).map_err(|_| {
                    StorageError::Invalid("stream retained-byte count overflowed".to_owned())
                })?,
            ),
        );
    } else {
        run.insert(sf::REPLAY_COMPLETE, Field::Bool(false));
    }
    transaction.put_stream_run(run_id, &run)?;
    Ok(sequence)
}

// ---------------------------------------------------------------------------
// Terminal run updates
// ---------------------------------------------------------------------------

pub(super) fn mark_replay_incomplete_in_txn(
    transaction: &mut WriteTxn<'_, '_>,
    run_id: &str,
    latest_sequence: i64,
) -> Result<(), StorageError> {
    let Some(mut run) = transaction.stream_run(run_id)? else {
        return Ok(());
    };
    if run.text(sf::STATUS)? == "running" {
        run.insert(
            "latest_sequence",
            Field::I64(run.integer(sf::LATEST_SEQUENCE)?.max(latest_sequence)),
        );
        run.insert(sf::REPLAY_COMPLETE, Field::Bool(false));
        transaction.put_stream_run(run_id, &run)?;
    }
    Ok(())
}

pub(in crate::gateway) async fn finish_run(
    db: &Database,
    run_id: &str,
    status: &str,
    error: Option<&str>,
) -> Result<(), StorageError> {
    finish_run_with_settings(db, run_id, status, error, UpstreamSettings::default()).await
}

pub(in crate::gateway) async fn finish_run_with_settings(
    db: &Database,
    run_id: &str,
    status: &str,
    error: Option<&str>,
    upstream: UpstreamSettings,
) -> Result<(), StorageError> {
    let run_id = run_id.to_owned();
    let status = status.to_owned();
    let error = error.map(|message| truncate_error(message, upstream.continuity_setup_error_bytes));
    let finished_at = crate::infra::db::utc_timestamp_now()?;
    db.write(move |transaction| {
        finish_run_in_txn(
            transaction,
            &run_id,
            &status,
            error.as_deref(),
            &finished_at,
        )
    })
    .await
}

pub(super) fn finish_run_in_txn(
    transaction: &mut WriteTxn<'_, '_>,
    run_id: &str,
    status: &str,
    error: Option<&str>,
    finished_at: &str,
) -> Result<(), StorageError> {
    debug_assert!(matches!(status, "completed" | "failed" | "cancelled"));
    let Some(mut run) = transaction.stream_run(run_id)? else {
        return Ok(());
    };
    if run.text(sf::STATUS)? == "running" {
        run.insert(sf::STATUS, Field::Text(status.to_owned()));
        run.insert(
            sf::ERROR,
            error
                .map(str::to_owned)
                .map(Field::Text)
                .unwrap_or(Field::Null),
        );
        run.insert(sf::FINISHED_AT, Field::Text(finished_at.to_owned()));
        transaction.put_stream_run(run_id, &run)?;
    }
    Ok(())
}
