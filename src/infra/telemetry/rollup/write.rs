use super::{Contribution, ROW_MINUTE_FIELD, RowFacts, series_key};
use crate::infra::{
    db,
    storage::{Database, Field, Record, StorageError, Table, WriteTxn},
    telemetry::{
        MINUTE_RETENTION, STATISTICS_RANGES, aggregate::Counts, counts_record,
        history::request_log_created_at, minute_key, record_counts, top_index_key, window_key,
    },
};
use std::collections::HashMap;

/// Log rows one rebuild transaction may visit.
const REBUILD_BATCH_ROWS: usize = 256;
/// Rebuild transactions one maintenance tick may run, so a large history
/// backfills over several ticks without holding the writer for long.
const REBUILD_STEPS_PER_TICK: usize = 16;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Direction {
    Add,
    Remove,
}

/// The last minute each window's expiry has processed, as a storage key. A
/// dimension key at or before it is already expired for that window, so writes
/// to it must not add to that window.
pub(crate) struct ExpiryCursors([Option<String>; 3]);

impl ExpiryCursors {
    pub(crate) fn load(transaction: &WriteTxn<'_, '_>) -> Result<Self, StorageError> {
        let mut keys = [None, None, None];
        for (index, (window_minutes, _)) in STATISTICS_RANGES.iter().enumerate() {
            if let Some(record) =
                transaction.get::<Record>(Table::UsageExpiryCursor, &window_minutes.to_string())?
            {
                let minute = record.integer("cursor_minute")?;
                let kind = record.integer("cursor_dimension_kind")?;
                let id = record.text("cursor_dimension_id")?;
                keys[index] = Some(minute_key(minute, kind, id)?);
            }
        }
        Ok(Self(keys))
    }

    fn expired(&self, window_index: usize, key: &str) -> bool {
        self.0[window_index]
            .as_deref()
            .is_some_and(|cursor| key <= cursor)
    }
}

/// Net change to one minute dimension within a write batch.
struct Pending {
    minute: i64,
    kind: i64,
    id: String,
    series: bool,
    added: Counts,
    removed: Counts,
}

/// Rollup changes of one write transaction, merged per minute dimension. A batch
/// of rows then writes each aggregate once instead of once per row, which keeps
/// the writer ahead of the telemetry queue under load.
#[derive(Default)]
pub(crate) struct RollupBatch {
    pending: HashMap<String, Pending>,
}

impl RollupBatch {
    /// Records a row's contributions for `minute`. Minutes older than the minute
    /// retention are dropped, since no window or series reads them.
    pub(crate) fn record(
        &mut self,
        minute: i64,
        contributions: &[Contribution],
        direction: Direction,
        current_minute: i64,
    ) -> Result<(), StorageError> {
        if minute < current_minute.saturating_sub(MINUTE_RETENTION) {
            return Ok(());
        }
        for contribution in contributions {
            let key = minute_key(minute, contribution.kind, &contribution.id)?;
            let pending = self.pending.entry(key).or_insert_with(|| Pending {
                minute,
                kind: contribution.kind,
                id: contribution.id.clone(),
                series: contribution.series,
                added: Counts::default(),
                removed: Counts::default(),
            });
            match direction {
                Direction::Add => pending.added = pending.added.add(contribution.counts),
                Direction::Remove => pending.removed = pending.removed.add(contribution.counts),
            }
        }
        Ok(())
    }

    /// Applies every merged change to the minute records, series rows and the
    /// windows that have not expired the minute.
    pub(crate) fn flush(
        self,
        transaction: &mut WriteTxn<'_, '_>,
        cursors: &ExpiryCursors,
    ) -> Result<(), StorageError> {
        for (key, pending) in self.pending {
            let minute_counts =
                read_counts(transaction, Table::UsageMinutes, &key)?.unwrap_or_default();
            let minute_updated = minute_counts.add(pending.added).subtract(pending.removed);
            transaction.put(Table::UsageMinutes, &key, &counts_record(minute_updated))?;
            if pending.series {
                let series_row = series_key(pending.minute, pending.kind, &pending.id);
                let series_counts =
                    read_counts(transaction, Table::UsageSeriesMinutes, &series_row)?
                        .unwrap_or_default();
                let series_updated = series_counts.add(pending.added).subtract(pending.removed);
                transaction.put(
                    Table::UsageSeriesMinutes,
                    &series_row,
                    &counts_record(series_updated),
                )?;
            }
            for (index, (window_minutes, _)) in STATISTICS_RANGES.iter().enumerate() {
                if cursors.expired(index, &key) {
                    continue;
                }
                let aggregate_key = window_key(*window_minutes, pending.kind, &pending.id)?;
                let current = read_counts(transaction, Table::UsageWindows, &aggregate_key)?
                    .unwrap_or_default();
                let updated = current.add(pending.added).subtract(pending.removed);
                store_window(
                    transaction,
                    *window_minutes,
                    pending.kind,
                    &pending.id,
                    &aggregate_key,
                    current,
                    updated,
                )?;
            }
        }
        Ok(())
    }
}

pub(crate) fn read_counts(
    transaction: &WriteTxn<'_, '_>,
    table: Table,
    key: &str,
) -> Result<Option<Counts>, StorageError> {
    transaction
        .get::<Record>(table, key)?
        .map(|record| record_counts(&record))
        .transpose()
}

/// Writes one window aggregate and keeps its ranking index in step. A window
/// that drops to zero requests is removed, as expiry does.
pub(crate) fn store_window(
    transaction: &mut WriteTxn<'_, '_>,
    window_minutes: i64,
    kind: i64,
    id: &str,
    aggregate_key: &str,
    current: Counts,
    updated: Counts,
) -> Result<(), StorageError> {
    if current.requests > 0 {
        transaction.delete(
            Table::StatisticsIndex,
            &top_index_key(window_minutes, kind, current.requests, id)?,
        )?;
    }
    if updated.requests <= 0 {
        transaction.delete(Table::UsageWindows, aggregate_key)?;
        return Ok(());
    }
    transaction.put(Table::UsageWindows, aggregate_key, &counts_record(updated))?;
    transaction.put(
        Table::StatisticsIndex,
        &top_index_key(window_minutes, kind, updated.requests, id)?,
        &id.to_owned(),
    )
}

/// Attributes a stored row's contributions to `current_minute` within the batch
/// that stores it. `previous` is the row as stored before this write, if any: its
/// earlier contribution is removed from the minute it was attributed to, so an
/// attempt that replaces an earlier one leaves the totals counting it once.
pub(crate) fn attribute_row(
    batch: &mut RollupBatch,
    previous: Option<&Record>,
    mut stored: Record,
    current_minute: i64,
) -> Result<Record, StorageError> {
    if let Some(previous) = previous
        && let Some(Field::I64(previous_minute)) = previous.field(ROW_MINUTE_FIELD)
    {
        let old = RowFacts::from_record(previous)?;
        batch.record(
            *previous_minute,
            &old.contributions(),
            Direction::Remove,
            current_minute,
        )?;
    }
    let new = RowFacts::from_record(&stored)?;
    batch.record(
        current_minute,
        &new.contributions(),
        Direction::Add,
        current_minute,
    )?;
    stored.insert(ROW_MINUTE_FIELD, Field::I64(current_minute));
    Ok(stored)
}

/// Runs rebuild transactions while the rollups are pending, at most
/// `REBUILD_STEPS_PER_TICK` per call.
pub(crate) async fn rebuild_rollups(
    db: &Database,
    current_minute: i64,
) -> Result<(), StorageError> {
    if db.read(super::read::rollups_ready).await? {
        return Ok(());
    }
    for _ in 0..REBUILD_STEPS_PER_TICK {
        if rebuild_rollups_step(db, current_minute).await? {
            break;
        }
    }
    Ok(())
}

/// Attributes up to one batch of rows that predate the rollups, walking request
/// logs newest first. Returns true once every row in the rollup horizon has been
/// attributed and `rollup_ready` is set.
async fn rebuild_rollups_step(db: &Database, current_minute: i64) -> Result<bool, StorageError> {
    db.write_untracked(move |transaction| rebuild_batch(transaction, current_minute))
        .await
}

fn rebuild_batch(
    transaction: &mut WriteTxn<'_, '_>,
    current_minute: i64,
) -> Result<bool, StorageError> {
    let mut state = transaction
        .get::<Record>(Table::StatisticsState, "singleton")?
        .ok_or_else(|| StorageError::Invalid("request statistics state is missing".to_owned()))?;
    if matches!(state.field("rollup_ready"), Some(Field::Bool(true))) {
        return Ok(true);
    }
    let after = state
        .optional_text("rollup_rebuild_after")?
        .map(str::to_owned);
    let page = transaction.scan_prefix_reverse_after::<String>(
        Table::RequestLogIndex,
        db::REQUEST_LOG_INDEX_PREFIX,
        after.as_deref(),
        REBUILD_BATCH_ROWS,
    )?;
    let horizon = STATISTICS_RANGES
        .iter()
        .map(|(minutes, _)| *minutes)
        .max()
        .unwrap_or(0);
    let cutoff_minute = current_minute.saturating_sub(horizon);
    let cursors = ExpiryCursors::load(transaction)?;
    let mut batch = RollupBatch::default();
    let mut finished = page.len() < REBUILD_BATCH_ROWS;
    let mut last = None;
    for (index_key, id) in page {
        let minute = request_log_created_at(&index_key)?.div_euclid(60);
        if minute < cutoff_minute {
            finished = true;
            break;
        }
        last = Some(index_key);
        let mut record = transaction
            .get::<Record>(Table::RequestLogs, &id)?
            .ok_or_else(|| {
                StorageError::Invalid("request log index points to a missing record".to_owned())
            })?;
        if record.field(ROW_MINUTE_FIELD).is_some() {
            continue;
        }
        let facts = RowFacts::from_record(&record)?;
        batch.record(
            minute,
            &facts.contributions(),
            Direction::Add,
            current_minute,
        )?;
        record.insert(ROW_MINUTE_FIELD, Field::I64(minute));
        transaction.put(Table::RequestLogs, &id, &record)?;
    }
    batch.flush(transaction, &cursors)?;
    if finished {
        state.insert("rollup_ready", Field::Bool(true));
        state.insert("rollup_rebuild_after", Field::Null);
    } else if let Some(last) = last {
        state.insert("rollup_rebuild_after", Field::Text(last));
    }
    transaction.put(Table::StatisticsState, "singleton", &state)?;
    Ok(finished)
}
