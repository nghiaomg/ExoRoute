//! Request-log lifecycle: startup index repair and retention pruning.
//!
//! The time and API key secondary indexes are reconciled at startup so older
//! environments keep showing history, and pruned in bounded batches so the
//! retention worker can yield between batches.

use super::{REQUEST_LOG_INDEX_FORMAT_KEY, REQUEST_LOG_INDEX_FORMAT_VERSION};
use crate::infra::{
    db::keys::{
        REQUEST_LOG_API_KEY_INDEX_PREFIX, REQUEST_LOG_DESC_INDEX_PREFIX, REQUEST_LOG_INDEX_PREFIX,
        request_log_api_key_index_key, request_log_index_key,
    },
    storage::{Database, Record, StorageError, Table},
};
use std::time::Duration;

/// Records examined per repair page. Repair pages by cursor until the
/// whole table is indexed, so a table larger than one page converges over
/// successive bounded writes instead of failing or staying half-indexed.
pub(in crate::infra::db) const REQUEST_LOG_INDEX_REPAIR_PAGE_SIZE: usize = 10_000;
/// Request-log reads for admin listing and per-key export.
pub trait RequestLogStore {
    fn request_log_record(&self, id: &str) -> Result<Option<Record>, StorageError>;
    fn request_log_index_page(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    fn request_log_index_reverse_page(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
}

impl RequestLogStore for crate::infra::storage::ReadTxn<'_, '_> {
    fn request_log_record(&self, id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::RequestLogs, id)
    }
    fn request_log_index_page(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_after::<String>(Table::RequestLogIndex, prefix, after, limit)
    }
    fn request_log_index_reverse_page(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_reverse_after::<String>(Table::RequestLogIndex, prefix, after, limit)
    }
}

impl RequestLogStore for crate::infra::storage::WriteTxn<'_, '_> {
    fn request_log_record(&self, id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::RequestLogs, id)
    }
    fn request_log_index_page(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_after::<String>(Table::RequestLogIndex, prefix, after, limit)
    }
    fn request_log_index_reverse_page(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_reverse_after::<String>(Table::RequestLogIndex, prefix, after, limit)
    }
}

pub(in crate::infra::db) const REQUEST_LOG_PRUNE_BATCH_SIZE: usize = 1_000;

#[cfg(test)]
pub(in crate::infra::db) const REQUEST_LOG_INDEX_FORMAT_KEY_FOR_TEST: &str =
    REQUEST_LOG_INDEX_FORMAT_KEY;
#[cfg(test)]
pub(in crate::infra::db) const REQUEST_LOG_INDEX_FORMAT_VERSION_FOR_TEST: u32 =
    REQUEST_LOG_INDEX_FORMAT_VERSION;

/// Request history is ordered through secondary indexes. Older
/// environments may contain request records written before those indexes were
/// introduced, which makes the Requests page appear empty even though the
/// records are present. Reconcile the index set during startup so a
/// stale "already repaired" marker cannot hide missing request history.
/// Repair is paged by cursor: each pass indexes one bounded page and
/// re-runs on the next startup until the counts agree, so an oversized
/// table converges instead of being silently half-indexed.
pub(in crate::infra::db) async fn repair_request_log_indexes(
    database: &Database,
) -> Result<(), StorageError> {
    let needs_repair = database
        .read(|transaction| {
            let repaired = transaction.get::<u32>(Table::Meta, REQUEST_LOG_INDEX_FORMAT_KEY)?;
            let request_count = transaction
                .get::<i64>(Table::Meta, "request_log_count")?
                .ok_or_else(|| {
                    StorageError::Invalid("request log counter is missing".to_owned())
                })?;
            if request_count < 0 {
                return Err(StorageError::Invalid(
                    "request log counter is invalid".to_owned(),
                ));
            }
            if repaired != Some(REQUEST_LOG_INDEX_FORMAT_VERSION) {
                return Ok(true);
            }
            // With a current format marker, compare index cardinalities
            // page by page instead of materializing the whole table: the
            // first page that disagrees proves repair is still needed.
            let mut cursor: Option<String> = None;
            loop {
                let page = transaction.scan_prefix_after::<Record>(
                    Table::RequestLogs,
                    "",
                    cursor.as_deref(),
                    REQUEST_LOG_INDEX_REPAIR_PAGE_SIZE,
                )?;
                if page.is_empty() {
                    // All primary rows examined in earlier pages and every
                    // index entry was present.
                    return Ok(false);
                }
                let page_len = page.len();
                for (id, record) in &page {
                    cursor = Some(id.clone());
                    let created_at = record.text("created_at")?;
                    let time_key = request_log_index_key(created_at, id)?;
                    if transaction
                        .get::<String>(Table::RequestLogIndex, &time_key)?
                        .is_none()
                    {
                        return Ok(true);
                    }
                    if let Some(api_key_id) = record.optional_text("api_key_id")? {
                        let per_key = request_log_api_key_index_key(api_key_id, created_at, id)?;
                        if transaction
                            .get::<String>(Table::RequestLogIndex, &per_key)?
                            .is_none()
                        {
                            return Ok(true);
                        }
                    }
                }
                if page_len < REQUEST_LOG_INDEX_REPAIR_PAGE_SIZE {
                    return Ok(false);
                }
            }
        })
        .await?;
    if !needs_repair {
        return Ok(());
    }

    // Rebuild the indexes page by page. Each pass clears the index
    // entries for its page? No: a pass clears every index entry once, then
    // indexes one primary page and records progress in the format marker
    // only when the final page lands. If the process dies mid-repair the
    // next startup re-enters this path (marker still stale) and restarts,
    // so the table can never be stamped complete while half-indexed.
    database
        .write_untracked(|transaction| {
            for prefix in [
                REQUEST_LOG_INDEX_PREFIX,
                REQUEST_LOG_DESC_INDEX_PREFIX,
                REQUEST_LOG_API_KEY_INDEX_PREFIX,
            ] {
                let mut cursor: Option<String> = None;
                loop {
                    let page = transaction.scan_prefix_after::<String>(
                        Table::RequestLogIndex,
                        prefix,
                        cursor.as_deref(),
                        REQUEST_LOG_INDEX_REPAIR_PAGE_SIZE,
                    )?;
                    if page.is_empty() {
                        break;
                    }
                    let page_len = page.len();
                    for (key, _) in &page {
                        cursor = Some(key.clone());
                        transaction.delete(Table::RequestLogIndex, key)?;
                    }
                    if page_len < REQUEST_LOG_INDEX_REPAIR_PAGE_SIZE {
                        break;
                    }
                }
            }
            Ok(())
        })
        .await?;

    let mut cursor: Option<String> = None;
    let mut indexed_total: usize = 0;
    loop {
        let progress = database
            .write_untracked({
                let cursor = cursor.clone();
                move |transaction| {
                    let page = transaction.scan_prefix_after::<Record>(
                        Table::RequestLogs,
                        "",
                        cursor.as_deref(),
                        REQUEST_LOG_INDEX_REPAIR_PAGE_SIZE,
                    )?;
                    let page_len = page.len();
                    let mut last_id: Option<String> = None;
                    for (id, record) in &page {
                        last_id = Some(id.clone());
                        let created_at = record.text("created_at")?;
                        let index_key = request_log_index_key(created_at, id)?;
                        transaction.put(Table::RequestLogIndex, &index_key, id)?;
                        if let Some(api_key_id) = record.optional_text("api_key_id")? {
                            let per_key =
                                request_log_api_key_index_key(api_key_id, created_at, id)?;
                            transaction.put(Table::RequestLogIndex, &per_key, id)?;
                        }
                    }
                    Ok((page_len, last_id))
                }
            })
            .await?;
        let (page_len, last_id) = progress;
        indexed_total = indexed_total.saturating_add(page_len);
        if page_len < REQUEST_LOG_INDEX_REPAIR_PAGE_SIZE {
            break;
        }
        let Some(next) = last_id else { break };
        cursor = Some(next);
    }

    let total_for_write = indexed_total;
    database
        .write_untracked(move |transaction| {
            let request_count = i64::try_from(total_for_write).map_err(|_| {
                StorageError::Invalid("request log count is outside the supported range".to_owned())
            })?;
            transaction.put(Table::Meta, "request_log_count", &request_count)?;
            transaction.put(
                Table::Meta,
                REQUEST_LOG_INDEX_FORMAT_KEY,
                &REQUEST_LOG_INDEX_FORMAT_VERSION,
            )
        })
        .await
}

/// The ascending time index supports reverse scans, so older descending
/// entries can be removed without changing which logs remain reachable.
pub(in crate::infra::db) async fn drop_legacy_descending_index(
    database: &Database,
) -> Result<(), StorageError> {
    loop {
        let deleted = database
            .write_untracked(|transaction| {
                let entries = transaction.scan_prefix::<String>(
                    Table::RequestLogIndex,
                    REQUEST_LOG_DESC_INDEX_PREFIX,
                    REQUEST_LOG_PRUNE_BATCH_SIZE,
                )?;
                let count = entries.len();
                for (key, _) in entries {
                    transaction.delete(Table::RequestLogIndex, &key)?;
                }
                Ok(count)
            })
            .await?;
        if deleted < REQUEST_LOG_PRUNE_BATCH_SIZE {
            return Ok(());
        }
    }
}

/// Remove at most one bounded batch from the oldest end of the time index.
/// The retention worker can yield and retry until this returns `false`.
pub async fn prune_request_logs_batch(
    database: &Database,
    retention_days: u32,
    max_rows: u32,
) -> Result<bool, String> {
    let retention_days = retention_days.clamp(1, 365);
    let max_rows = max_rows.clamp(1, 100_000);
    let cutoff =
        super::clock::utc_timestamp_before(Duration::from_secs(u64::from(retention_days) * 86_400))
            .map_err(|error| error.to_string())?;
    database
        .write_untracked(move |transaction| {
            let request_count = transaction
                .get::<i64>(Table::Meta, "request_log_count")?
                .ok_or_else(|| {
                    StorageError::Invalid("request log counter is missing".to_owned())
                })?;
            if request_count < 0 {
                return Err(StorageError::Invalid(
                    "request log counter is invalid".to_owned(),
                ));
            }
            let overflow = (request_count - i64::from(max_rows)).max(0);
            let entries = transaction.scan_prefix::<String>(
                Table::RequestLogIndex,
                REQUEST_LOG_INDEX_PREFIX,
                REQUEST_LOG_PRUNE_BATCH_SIZE,
            )?;
            let mut deleted = 0_i64;
            let mut changed = false;
            for (index_key, id) in entries {
                let Some((created_at, _)) = index_key
                    .strip_prefix(REQUEST_LOG_INDEX_PREFIX)
                    .and_then(|suffix| suffix.split_once('/'))
                else {
                    return Err(StorageError::Invalid(
                        "request log index entry is malformed".to_owned(),
                    ));
                };
                if created_at >= cutoff.as_str() && deleted >= overflow {
                    break;
                }
                // The per-key index entry is derived from the primary row,
                // so read (and own) the key id before the row is deleted.
                let api_key_id = match transaction.get::<Record>(Table::RequestLogs, &id)? {
                    Some(record) => record.optional_text("api_key_id")?.map(str::to_owned),
                    None => None,
                };
                let record_removed = transaction.delete(Table::RequestLogs, &id)?;
                changed |= transaction.delete(Table::RequestLogIndex, &index_key)?;
                if let Some(api_key_id) = api_key_id.as_deref() {
                    let per_key = request_log_api_key_index_key(api_key_id, created_at, &id)?;
                    changed |= transaction.delete(Table::RequestLogIndex, &per_key)?;
                }
                if record_removed {
                    deleted += 1;
                }
            }
            if deleted > 0 {
                transaction.put(
                    Table::Meta,
                    "request_log_count",
                    &request_count.saturating_sub(deleted),
                )?;
            }
            Ok(changed)
        })
        .await
        .map_err(|error| format!("could not prune request logs: {error}"))
}
