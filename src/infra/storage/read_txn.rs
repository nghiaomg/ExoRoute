//! Read-only view over a SQLite read transaction.
//!
//! Every scan is prefix-bounded and limit-bounded so request handlers cannot
//! materialize user-growable tables with a single call.

use crate::infra::storage::{StorageError, Table, codec, keys, sql};
use rusqlite::Transaction;
use serde::de::DeserializeOwned;

/// Result adapter for [`ReadTxn::fold_prefix`]: accepts closures that return
/// either a plain accumulator or a `Result` so callers can propagate storage
/// or domain errors without a separate helper.
pub trait FoldPrefixResult<A> {
    fn into_fold_result(self) -> Result<A, StorageError>;
}

impl<A> FoldPrefixResult<A> for A {
    fn into_fold_result(self) -> Result<A, StorageError> {
        Ok(self)
    }
}

impl<A, E> FoldPrefixResult<A> for Result<A, E>
where
    E: Into<StorageError>,
{
    fn into_fold_result(self) -> Result<A, StorageError> {
        self.map_err(Into::into)
    }
}

/// Result adapter for [`ReadTxn::for_each_prefix`].
pub trait ForEachPrefixResult {
    fn into_for_each_result(self) -> Result<(), StorageError>;
}

impl ForEachPrefixResult for () {
    fn into_for_each_result(self) -> Result<(), StorageError> {
        Ok(())
    }
}

impl<E> ForEachPrefixResult for Result<(), E>
where
    E: Into<StorageError>,
{
    fn into_for_each_result(self) -> Result<(), StorageError> {
        self.map_err(Into::into)
    }
}

pub struct ReadTxn<'view, 'env> {
    pub(super) transaction: &'view Transaction<'env>,
    pub(super) request_logs: &'view Transaction<'env>,
}

impl<'view, 'env> ReadTxn<'view, 'env> {
    /// The transaction of the file that stores `table`.
    pub(super) fn tx(&self, table: Table) -> &'view Transaction<'env> {
        if table.in_request_log_file() {
            self.request_logs
        } else {
            self.transaction
        }
    }
}

impl ReadTxn<'_, '_> {
    pub fn get<T: DeserializeOwned>(
        &self,
        table: Table,
        key: &str,
    ) -> Result<Option<T>, StorageError> {
        keys::validate_key(key)?;
        sql::get_value(self.tx(table), table, key)
    }

    pub fn scan_prefix<T: DeserializeOwned>(
        &self,
        table: Table,
        prefix: &str,
        limit: usize,
    ) -> Result<Vec<(String, T)>, StorageError> {
        self.scan_prefix_after(table, prefix, None, limit)
    }

    pub fn scan_prefix_after<T: DeserializeOwned>(
        &self,
        table: Table,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, T)>, StorageError> {
        keys::validate_prefix(prefix)?;
        if let Some(cursor) = after {
            keys::validate_key(cursor)?;
        }
        let mut values = Vec::with_capacity(limit.min(256));
        sql::visit_rows(
            self.tx(table),
            table,
            prefix,
            after,
            false,
            limit,
            |key, encoding, bytes| {
                values.push((key.to_owned(), sql::decode_value(encoding, bytes)?));
                Ok(true)
            },
        )?;
        Ok(values)
    }

    /// Folds over at most `limit` records whose key starts with `prefix`,
    /// deserializing one record at a time instead of materializing the whole
    /// scan into a `Vec`. The accumulator is returned directly.
    pub fn fold_prefix<T, A, F, R>(
        &self,
        table: Table,
        prefix: &str,
        limit: usize,
        init: A,
        mut f: F,
    ) -> Result<A, StorageError>
    where
        T: DeserializeOwned,
        F: FnMut(A, &str, T) -> R,
        R: FoldPrefixResult<A>,
    {
        keys::validate_prefix(prefix)?;
        let mut acc = Some(init);
        sql::visit_rows(
            self.tx(table),
            table,
            prefix,
            None,
            false,
            limit,
            |key, encoding, bytes| {
                let decoded: T = sql::decode_value(encoding, bytes)?;
                let current = acc
                    .take()
                    .ok_or_else(|| StorageError::Invalid("fold accumulator was lost".to_owned()))?;
                acc = Some(f(current, key, decoded).into_fold_result()?);
                Ok(true)
            },
        )?;
        acc.ok_or_else(|| StorageError::Invalid("fold accumulator was lost".to_owned()))
    }

    /// Visits at most `limit` records whose key starts with `prefix` without
    /// collecting them into a `Vec`. The visitor may be infallible or return a
    /// `Result`; any error stops the scan.
    pub fn for_each_prefix<T, F, R>(
        &self,
        table: Table,
        prefix: &str,
        limit: usize,
        mut f: F,
    ) -> Result<(), StorageError>
    where
        T: DeserializeOwned,
        F: FnMut(&str, T) -> R,
        R: ForEachPrefixResult,
    {
        keys::validate_prefix(prefix)?;
        sql::visit_rows(
            self.tx(table),
            table,
            prefix,
            None,
            false,
            limit,
            |key, encoding, bytes| {
                let decoded: T = sql::decode_value(encoding, bytes)?;
                f(key, decoded).into_for_each_result()?;
                Ok(true)
            },
        )
    }

    pub fn for_each_reverse_range<T, F>(
        &self,
        table: Table,
        start: &str,
        end: &str,
        limit: usize,
        mut visit: F,
    ) -> Result<(), StorageError>
    where
        T: DeserializeOwned,
        F: FnMut(&str, T) -> Result<(), StorageError>,
    {
        keys::validate_key(start)?;
        keys::validate_key(end)?;
        sql::visit_reverse_range(
            self.tx(table),
            table,
            start,
            end,
            limit,
            |key, encoding, bytes| visit(key, sql::decode_value(encoding, bytes)?),
        )
    }

    /// Like [`ReadTxn::for_each_reverse_range`], but `accept` decides each row from
    /// its key before the value is decoded, so a rejected row costs no decode.
    /// `accept` runs for every row the bounded range returns, in the same order.
    pub fn for_each_reverse_range_where<T, A, F>(
        &self,
        table: Table,
        start: &str,
        end: &str,
        limit: usize,
        mut accept: A,
        mut visit: F,
    ) -> Result<(), StorageError>
    where
        T: DeserializeOwned,
        A: FnMut(&str) -> Result<bool, StorageError>,
        F: FnMut(&str, T) -> Result<(), StorageError>,
    {
        keys::validate_key(start)?;
        keys::validate_key(end)?;
        sql::visit_reverse_range(
            self.tx(table),
            table,
            start,
            end,
            limit,
            |key, encoding, bytes| {
                if accept(key)? {
                    visit(key, sql::decode_value(encoding, bytes)?)?;
                }
                Ok(())
            },
        )
    }

    pub fn scan_prefix_reverse_after<T: DeserializeOwned>(
        &self,
        table: Table,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, T)>, StorageError> {
        keys::validate_prefix(prefix)?;
        if let Some(cursor) = after {
            keys::validate_key(cursor)?;
        }
        let mut values = Vec::with_capacity(limit.min(256));
        sql::visit_rows(
            self.tx(table),
            table,
            prefix,
            after,
            true,
            limit,
            |key, encoding, bytes| {
                values.push((key.to_owned(), sql::decode_value(encoding, bytes)?));
                Ok(true)
            },
        )?;
        Ok(values)
    }

    pub(super) fn snapshot_entries(
        &self,
        include_request_logs: bool,
        max_bytes: usize,
    ) -> Result<Vec<super::SnapshotEntry>, StorageError> {
        use super::{Field, MAX_SNAPSHOT_ENTRIES, Record, SnapshotEntry};
        let mut entries = Vec::new();
        let mut bytes_seen = 0usize;
        for &table in Table::ALL {
            if super::snapshot::excluded_from_snapshot(table, include_request_logs) {
                continue;
            }
            sql::visit_rows(
                self.tx(table),
                table,
                "",
                None,
                false,
                MAX_SNAPSHOT_ENTRIES + 1,
                |key, encoding, bytes| {
                    if table == Table::Meta && key == "storage_format_version" {
                        return Ok(true);
                    }
                    let raw = codec::decode_stored(encoding, bytes)?;
                    let value = if !include_request_logs
                        && table == Table::Meta
                        && key == "request_log_count"
                    {
                        codec::encode_record(&0_i64)?
                    } else if !include_request_logs && table == Table::ApiKeys {
                        let mut record: Record = codec::decode_record(&raw)?;
                        record.insert("request_count", Field::I64(0));
                        codec::encode_record(&record)?
                    } else if table == Table::RequestLogs {
                        codec::compress_record_payload(&raw)?
                    } else {
                        raw.into_owned()
                    };
                    bytes_seen = bytes_seen
                        .checked_add(key.len())
                        .and_then(|size| size.checked_add(value.len()))
                        .ok_or_else(|| {
                            StorageError::Invalid("storage snapshot size overflowed".to_owned())
                        })?;
                    if bytes_seen > max_bytes || entries.len() >= MAX_SNAPSHOT_ENTRIES {
                        return Err(StorageError::Invalid(
                            "storage snapshot exceeds its configured size or record limit"
                                .to_owned(),
                        ));
                    }
                    entries.push(SnapshotEntry {
                        table,
                        key: key.to_owned(),
                        value,
                    });
                    Ok(true)
                },
            )?;
        }
        Ok(entries)
    }
}
