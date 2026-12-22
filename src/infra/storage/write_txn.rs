//! Mutable view over an LMDB write transaction.
//!
//! Writes go through the single-writer gate in `environment.rs`; this view
//! only exposes bounded put/delete helpers plus snapshot restore.

use super::request_packs::{self, ActivePack, PackReader, PackWriter, Pointer};
use crate::infra::storage::environment::RawDatabase;
use crate::infra::storage::{StorageError, Table, codec, keys};
use serde::Serialize;
use serde::de::DeserializeOwned;

pub struct WriteTxn<'view, 'env> {
    pub(super) txn: &'view mut heed::RwTxn<'env>,
    pub(super) tables: &'view std::collections::HashMap<Table, RawDatabase>,
    pub(super) packs: PackReader<'view>,
    pub(super) pack_writer: PackWriter<'view>,
}

impl WriteTxn<'_, '_> {
    fn database(&self, table: Table) -> Result<&RawDatabase, StorageError> {
        self.tables.get(&table).ok_or_else(|| {
            StorageError::Invalid(format!("LMDB table '{}' is unavailable", table.name()))
        })
    }

    fn database_mut(&mut self, table: Table) -> Result<RawDatabase, StorageError> {
        self.tables.get(&table).cloned().ok_or_else(|| {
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
            .get(&*self.txn, key)?
            .map(|bytes| self.packs.decode(table, key, bytes))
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
            for item in database.range(&*self.txn, &range)? {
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
            for item in database.iter(&*self.txn)? {
                let (key, value) = item?;
                values.push((key.to_owned(), self.packs.decode(table, key, value)?));
                if values.len() == limit {
                    break;
                }
            }
        } else {
            for item in database.prefix_iter(&*self.txn, prefix)? {
                let (key, value) = item?;
                values.push((key.to_owned(), self.packs.decode(table, key, value)?));
                if values.len() == limit {
                    break;
                }
            }
        }
        Ok(values)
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
        for item in database.rev_prefix_iter(&*self.txn, prefix)? {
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

    pub fn put<T: Serialize>(
        &mut self,
        table: Table,
        key: &str,
        value: &T,
    ) -> Result<(), StorageError> {
        keys::validate_key(key)?;
        if table == Table::RequestLogs {
            return self.put_log_payload(key, &codec::encode_record_maybe_compressed(value)?);
        }
        let encoded = codec::encode_record(value)?;
        let stored = if table == Table::RequestLogIndex
            && request_packs::compact_index_value(key, &encoded)
        {
            &[][..]
        } else {
            &encoded
        };
        let database = self.database_mut(table)?;
        database.put(&mut *self.txn, key, stored)?;
        Ok(())
    }

    pub fn put_if_absent<T: Serialize>(
        &mut self,
        table: Table,
        key: &str,
        value: &T,
    ) -> Result<(), StorageError> {
        keys::validate_key(key)?;
        if self.database(table)?.get(&*self.txn, key)?.is_some() {
            return Err(StorageError::Conflict);
        }
        self.put(table, key, value)
    }

    fn log_pointer(&self, key: &str) -> Result<Option<Pointer>, StorageError> {
        self.database(Table::RequestLogs)?
            .get(&*self.txn, key)?
            .map(Pointer::decode)
            .transpose()
            .map(Option::flatten)
    }

    fn release_pack(&mut self, pointer: Pointer) -> Result<(), StorageError> {
        let key = request_packs::count_key(pointer.id);
        match self.get::<u64>(Table::Meta, &key)? {
            Some(1) => {
                self.delete(Table::Meta, &key)?;
            }
            Some(count) if count > 1 => self.put(Table::Meta, &key, &(count - 1))?,
            _ => {
                return Err(StorageError::Invalid(
                    "request pack reference count is missing".to_owned(),
                ));
            }
        }
        Ok(())
    }

    fn put_log_payload(&mut self, key: &str, payload: &[u8]) -> Result<(), StorageError> {
        if let Some(previous) = self.log_pointer(key)? {
            self.release_pack(previous)?;
        }
        let active = self.get::<ActivePack>(Table::Meta, request_packs::ACTIVE_KEY)?;
        let (active, pointer) = self.pack_writer.append(active, payload)?;
        let count_key = request_packs::count_key(pointer.id);
        let count = self.get::<u64>(Table::Meta, &count_key)?.unwrap_or(0);
        let count = count.checked_add(1).ok_or_else(|| {
            StorageError::Invalid("request pack reference count is exhausted".to_owned())
        })?;
        self.put(Table::Meta, &count_key, &count)?;
        self.put(Table::Meta, request_packs::ACTIVE_KEY, &active)?;
        let database = self.database_mut(Table::RequestLogs)?;
        database.put(&mut *self.txn, key, &pointer.encode())?;
        Ok(())
    }

    pub(super) fn pack_legacy_page(
        &mut self,
        after: Option<&str>,
    ) -> Result<Option<String>, StorageError> {
        let logs = self.database_mut(Table::RequestLogs)?;
        let lower = after.map_or(std::ops::Bound::Unbounded, std::ops::Bound::Excluded);
        let mut page = Vec::new();
        let mut bytes = 0usize;
        let mut last = None;
        let mut complete = true;
        let bounds = (lower, std::ops::Bound::Unbounded);
        for (index, row) in logs.range(&*self.txn, &bounds)?.enumerate() {
            let (key, payload) = row?;
            if index == 64
                || bytes.saturating_add(payload.len()) > 8 * 1024 * 1024 && last.is_some()
            {
                complete = false;
                break;
            }
            last = Some(key.to_owned());
            if Pointer::decode(payload)?.is_none() {
                bytes = bytes.saturating_add(payload.len());
                page.push((key.to_owned(), payload.to_vec()));
            }
        }
        if !page.is_empty() {
            self.put(Table::Meta, request_packs::COMPACT_KEY, &true)?;
        }
        for (key, payload) in page {
            let payload = if payload.len() >= codec::COMPRESSED_RECORD_MIN_BYTES
                && payload.first() != Some(&codec::COMPRESSED_RECORD_PREFIX)
            {
                let compressed = codec::compress_record_payload(&payload)?;
                if compressed.len() < payload.len() {
                    compressed
                } else {
                    payload
                }
            } else {
                payload
            };
            self.put_log_payload(&key, &payload)?;
        }
        Ok(if complete { None } else { last })
    }

    pub(super) fn compact_request_index_page(
        &mut self,
        after: Option<&str>,
    ) -> Result<Option<String>, StorageError> {
        let index = self.database_mut(Table::RequestLogIndex)?;
        let lower = after.map_or(std::ops::Bound::Unbounded, std::ops::Bound::Excluded);
        let mut keys = Vec::new();
        let mut last = None;
        let mut done = true;
        for (i, entry) in index
            .range(&*self.txn, &(lower, std::ops::Bound::Unbounded))?
            .enumerate()
        {
            let (key, value) = entry?;
            if i == 1024 {
                done = false;
                break;
            }
            last = Some(key.to_owned());
            if request_packs::compact_index_value(key, value) {
                keys.push(key.to_owned());
            }
        }
        if !keys.is_empty() {
            self.put(Table::Meta, request_packs::COMPACT_KEY, &true)?;
            for key in keys {
                index.put(&mut *self.txn, &key, &[])?;
            }
        }
        if done {
            self.put(Table::Meta, request_packs::MIGRATED_KEY, &true)?;
        }
        Ok(if done { None } else { last })
    }

    /// Write already-encoded bytes verbatim, bypassing record encoding and
    /// compression. Restore uses this to put exported bytes back exactly;
    /// tests use it to reproduce layouts written by older builds.
    pub(crate) fn put_raw(
        &mut self,
        table: Table,
        key: &str,
        value: &[u8],
    ) -> Result<(), StorageError> {
        keys::validate_key(key)?;
        let database = self.database_mut(table)?;
        database.put(&mut *self.txn, key, value)?;
        Ok(())
    }

    pub fn delete(&mut self, table: Table, key: &str) -> Result<bool, StorageError> {
        keys::validate_key(key)?;
        if table == Table::RequestLogs
            && let Some(pointer) = self.log_pointer(key)?
        {
            self.release_pack(pointer)?;
        }
        let database = self.database_mut(table)?;
        Ok(database.delete(&mut *self.txn, key)?)
    }

    pub fn delete_prefix(&mut self, table: Table, prefix: &str) -> Result<usize, StorageError> {
        keys::validate_prefix(prefix)?;
        if prefix.is_empty() {
            return Err(StorageError::Invalid(
                "deleting an entire LMDB table must use clear()".to_owned(),
            ));
        }
        let database = self.database_mut(table)?;
        let mut deleted = 0usize;
        loop {
            let keys = database
                .prefix_iter(&*self.txn, prefix)?
                .take(256)
                .map(|item| {
                    item.map(|(key, _)| key.to_owned())
                        .map_err(StorageError::from)
                })
                .collect::<Result<Vec<_>, _>>()?;
            if keys.is_empty() {
                break;
            }
            for key in keys {
                deleted = deleted.saturating_add(usize::from(self.delete(table, &key)?));
            }
        }
        Ok(deleted)
    }

    pub fn clear(&mut self, table: Table) -> Result<(), StorageError> {
        if table == Table::RequestLogs {
            self.delete_prefix(Table::Meta, request_packs::REF_PREFIX)?;
            self.delete(Table::Meta, request_packs::ACTIVE_KEY)?;
        }
        let database = self.database_mut(table)?;
        database.clear(&mut *self.txn)?;
        Ok(())
    }

    pub(super) fn replace_snapshot_entries(
        &mut self,
        entries: &[super::SnapshotEntry],
    ) -> Result<(), StorageError> {
        let storage_version = self
            .get::<u32>(Table::Meta, "storage_format_version")?
            .ok_or_else(|| {
                StorageError::Invalid("LMDB storage format version is missing".to_owned())
            })?;
        for &table in Table::ALL {
            self.clear(table)?;
        }
        self.put(Table::Meta, "storage_format_version", &storage_version)?;

        for entry in entries {
            // Restore writes the exported bytes back verbatim so a round-trip
            // through backup neither inflates nor re-compresses every row.
            if entry.table == Table::RequestLogs {
                self.put_log_payload(&entry.key, &entry.value)?;
            } else if entry.table == Table::RequestLogIndex
                && request_packs::compact_index_value(&entry.key, &entry.value)
            {
                self.put_raw(entry.table, &entry.key, &[])?;
            } else {
                self.put_raw(entry.table, &entry.key, &entry.value)?;
            }
        }
        self.put(Table::Meta, request_packs::MIGRATED_KEY, &true)
    }
}
