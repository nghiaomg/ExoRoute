//! Read-only view over an LMDB read transaction.
//!
//! All scans are prefix-bounded and limit-bounded so request handlers cannot
//! materialize user-growable tables with a single call.

use super::request_packs::{self, PackReader};
use crate::infra::storage::environment::RawDatabase;
use crate::infra::storage::{StorageError, Table, codec, keys};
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
    pub(super) txn: &'view heed::RoTxn<'env, heed::WithoutTls>,
    pub(super) tables: &'view std::collections::HashMap<Table, RawDatabase>,
    pub(super) packs: PackReader<'view>,
}

impl ReadTxn<'_, '_> {
    fn database(&self, table: Table) -> Result<&RawDatabase, StorageError> {
        self.tables.get(&table).ok_or_else(|| {
            StorageError::Invalid(format!("LMDB table '{}' is unavailable", table.name()))
        })
    }

    pub fn get<T: DeserializeOwned>(
        &self,
        table: Table,
        key: &str,
    ) -> Result<Option<T>, StorageError> {
        keys::validate_key(key)?;
        self.database(table)?
            .get(self.txn, key)?
            .map(|bytes| self.packs.decode(table, key, bytes))
            .transpose()
    }

    /// Read the stored bytes verbatim, without record decoding or
    /// decompression. Tests use this to assert on the stored layout; the
    /// typed `get` remains the only sanctioned read for domain callers.
    #[cfg(test)]
    pub(crate) fn get_raw(&self, table: Table, key: &str) -> Result<Option<Vec<u8>>, StorageError> {
        keys::validate_key(key)?;
        self.database(table)?
            .get(self.txn, key)?
            .map(|bytes| {
                self.packs
                    .payload(table, bytes)
                    .map(std::borrow::Cow::into_owned)
            })
            .transpose()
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
        if limit == 0 {
            return Ok(Vec::new());
        }
        keys::validate_prefix(prefix)?;
        if let Some(cursor) = after {
            keys::validate_key(cursor)?;
        }
        let database = self.database(table)?;
        let mut values = Vec::with_capacity(limit.min(256));
        if let Some(cursor) = after {
            let range = (
                std::ops::Bound::Excluded(cursor),
                std::ops::Bound::Unbounded,
            );
            for item in database.range(self.txn, &range)? {
                let (key, value) = item?;
                if !key.starts_with(prefix) {
                    break;
                }
                values.push((key.to_owned(), self.packs.decode(table, key, value)?));
                if values.len() == limit {
                    break;
                }
            }
        } else if prefix.is_empty() {
            for item in database.iter(self.txn)? {
                let (key, value) = item?;
                values.push((key.to_owned(), self.packs.decode(table, key, value)?));
                if values.len() == limit {
                    break;
                }
            }
        } else {
            for item in database.prefix_iter(self.txn, prefix)? {
                let (key, value) = item?;
                values.push((key.to_owned(), self.packs.decode(table, key, value)?));
                if values.len() == limit {
                    break;
                }
            }
        }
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
        if limit == 0 {
            return Ok(init);
        }
        keys::validate_prefix(prefix)?;
        let database = self.database(table)?;
        let mut acc = init;
        let mut seen = 0usize;
        if prefix.is_empty() {
            for item in database.iter(self.txn)? {
                let (key, value) = item?;
                let decoded: T = self.packs.decode(table, key, value)?;
                acc = f(acc, key, decoded).into_fold_result()?;
                seen += 1;
                if seen == limit {
                    break;
                }
            }
        } else {
            for item in database.prefix_iter(self.txn, prefix)? {
                let (key, value) = item?;
                let decoded: T = self.packs.decode(table, key, value)?;
                acc = f(acc, key, decoded).into_fold_result()?;
                seen += 1;
                if seen == limit {
                    break;
                }
            }
        }
        Ok(acc)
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
        if limit == 0 {
            return Ok(());
        }
        keys::validate_prefix(prefix)?;
        let database = self.database(table)?;
        let mut seen = 0usize;
        if prefix.is_empty() {
            for item in database.iter(self.txn)? {
                let (key, value) = item?;
                let decoded: T = self.packs.decode(table, key, value)?;
                f(key, decoded).into_for_each_result()?;
                seen += 1;
                if seen == limit {
                    break;
                }
            }
        } else {
            for item in database.prefix_iter(self.txn, prefix)? {
                let (key, value) = item?;
                let decoded: T = self.packs.decode(table, key, value)?;
                f(key, decoded).into_for_each_result()?;
                seen += 1;
                if seen == limit {
                    break;
                }
            }
        }
        Ok(())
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
        let database = self.database(table)?;
        let bounds = (
            std::ops::Bound::Included(start),
            std::ops::Bound::Excluded(end),
        );
        for entry in database.rev_range(self.txn, &bounds)?.take(limit) {
            let (key, value) = entry?;
            visit(key, self.packs.decode(table, key, value)?)?;
        }
        Ok(())
    }

    pub fn scan_prefix_reverse_after<T: DeserializeOwned>(
        &self,
        table: Table,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, T)>, StorageError> {
        if limit == 0 {
            return Ok(Vec::new());
        }
        keys::validate_prefix(prefix)?;
        if let Some(cursor) = after {
            keys::validate_key(cursor)?;
        }
        let database = self.database(table)?;
        let mut values = Vec::with_capacity(limit.min(256));
        if let Some(cursor) = after.filter(|cursor| cursor.starts_with(prefix)) {
            let bounds = (
                std::ops::Bound::Included(prefix),
                std::ops::Bound::Excluded(cursor),
            );
            for item in database.rev_range(self.txn, &bounds)?.take(limit) {
                let (key, value) = item?;
                values.push((key.to_owned(), self.packs.decode(table, key, value)?));
            }
            return Ok(values);
        }
        for item in database.rev_prefix_iter(self.txn, prefix)? {
            let (key, value) = item?;
            if after.is_some_and(|cursor| key >= cursor) {
                continue;
            }
            values.push((key.to_owned(), self.packs.decode(table, key, value)?));
            if values.len() == limit {
                break;
            }
        }
        Ok(values)
    }

    pub(super) fn snapshot_entries(
        &self,
        include_request_logs: bool,
        max_bytes: usize,
    ) -> Result<Vec<super::SnapshotEntry>, StorageError> {
        use super::{Field, MAX_SNAPSHOT_ENTRIES, Record};
        let mut entries = Vec::new();
        let mut bytes_seen = 0usize;
        for &table in Table::ALL {
            if super::snapshot::excluded_from_snapshot(table, include_request_logs) {
                continue;
            }
            let database = self.database(table)?;
            for item in database.iter(self.txn)? {
                let (raw_key, raw_value) = item?;
                let key = raw_key.to_owned();
                if table == Table::Meta
                    && (key == "storage_format_version" || request_packs::internal_key(&key))
                {
                    continue;
                }
                let value = if !include_request_logs
                    && table == Table::Meta
                    && key == "request_log_count"
                {
                    codec::encode_record(&0_i64)?
                } else if !include_request_logs && table == Table::ApiKeys {
                    let mut record: Record = codec::decode_record(raw_value)?;
                    record.insert("request_count", Field::I64(0));
                    codec::encode_record(&record)?
                } else {
                    self.packs
                        .snapshot_payload(table, &key, raw_value)?
                        .into_owned()
                };
                bytes_seen = bytes_seen
                    .checked_add(key.len())
                    .and_then(|size| size.checked_add(value.len()))
                    .ok_or_else(|| {
                        StorageError::Invalid("LMDB snapshot size overflowed".to_owned())
                    })?;
                if bytes_seen > max_bytes || entries.len() >= MAX_SNAPSHOT_ENTRIES {
                    return Err(StorageError::Invalid(
                        "LMDB snapshot exceeds its configured size or record limit".to_owned(),
                    ));
                }
                entries.push(super::SnapshotEntry { table, key, value });
            }
        }
        Ok(entries)
    }
}
