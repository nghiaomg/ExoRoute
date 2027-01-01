//! Mutable view over a SQLite write transaction.
//!
//! Writes go through the single-writer gate in `database.rs`; this view only
//! exposes bounded put/delete helpers plus snapshot restore.

use crate::infra::storage::{ReadTxn, StorageError, Table, codec, dictionary, keys, sql};
use rusqlite::Transaction;
use serde::Serialize;
use serde::de::DeserializeOwned;

pub struct WriteTxn<'view, 'env> {
    pub(super) transaction: &'view Transaction<'env>,
    pub(super) request_logs: &'view Transaction<'env>,
}

impl<'view, 'env> WriteTxn<'view, 'env> {
    /// The transaction of the file that stores `table`.
    fn tx(&self, table: Table) -> &'view Transaction<'env> {
        if table.in_request_log_file() {
            self.request_logs
        } else {
            self.transaction
        }
    }
}

impl WriteTxn<'_, '_> {
    fn reader(&self) -> ReadTxn<'_, '_> {
        ReadTxn {
            transaction: self.transaction,
            request_logs: self.request_logs,
        }
    }

    pub fn get<T: DeserializeOwned>(
        &self,
        table: Table,
        key: &str,
    ) -> Result<Option<T>, StorageError> {
        self.reader().get(table, key)
    }

    pub fn scan_prefix<T: DeserializeOwned>(
        &self,
        table: Table,
        prefix: &str,
        limit: usize,
    ) -> Result<Vec<(String, T)>, StorageError> {
        self.reader().scan_prefix(table, prefix, limit)
    }

    pub fn scan_prefix_after<T: DeserializeOwned>(
        &self,
        table: Table,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, T)>, StorageError> {
        self.reader().scan_prefix_after(table, prefix, after, limit)
    }

    pub fn scan_prefix_reverse_after<T: DeserializeOwned>(
        &self,
        table: Table,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, T)>, StorageError> {
        self.reader()
            .scan_prefix_reverse_after(table, prefix, after, limit)
    }

    pub fn put<T: Serialize>(
        &mut self,
        table: Table,
        key: &str,
        value: &T,
    ) -> Result<(), StorageError> {
        keys::validate_key(key)?;
        sql::put_value(self.tx(table), table, key, value)
    }

    pub fn put_if_absent<T: Serialize>(
        &mut self,
        table: Table,
        key: &str,
        value: &T,
    ) -> Result<(), StorageError> {
        keys::validate_key(key)?;
        let raw = codec::encode_record(value)?;
        sql::insert_new_raw(self.tx(table), table, key, &raw)
    }

    /// Write already-encoded raw bincode verbatim, bypassing typed encoding.
    /// Restore uses this to put exported payloads back exactly.
    pub(crate) fn put_raw(
        &mut self,
        table: Table,
        key: &str,
        value: &[u8],
    ) -> Result<(), StorageError> {
        keys::validate_key(key)?;
        sql::put_raw_value(self.tx(table), table, key, value)
    }

    pub fn delete(&mut self, table: Table, key: &str) -> Result<bool, StorageError> {
        keys::validate_key(key)?;
        sql::delete_key(self.tx(table), table, key)
    }

    pub fn delete_prefix(&mut self, table: Table, prefix: &str) -> Result<usize, StorageError> {
        keys::validate_prefix(prefix)?;
        if prefix.is_empty() {
            return Err(StorageError::Invalid(
                "deleting an entire table must use clear()".to_owned(),
            ));
        }
        sql::delete_prefix(self.tx(table), table, prefix)
    }

    pub fn clear(&mut self, table: Table) -> Result<(), StorageError> {
        sql::clear_table(self.tx(table), table)
    }

    pub(super) fn replace_snapshot_entries(
        &mut self,
        entries: &[super::SnapshotEntry],
    ) -> Result<(), StorageError> {
        let storage_version = self
            .get::<u32>(Table::Meta, "storage_format_version")?
            .ok_or_else(|| StorageError::Invalid("storage format version is missing".to_owned()))?;
        let dictionary = dictionary::request_log_dictionary_from_entries(entries);
        for &table in Table::ALL {
            self.clear(table)?;
        }
        self.put(Table::Meta, "storage_format_version", &storage_version)?;

        for entry in entries {
            if entry.table == Table::RequestLogs {
                let raw = codec::decode_snapshot_payload(&entry.value, dictionary.as_deref())?;
                self.put_raw(entry.table, &entry.key, &raw)?;
            } else {
                self.put_raw(entry.table, &entry.key, &entry.value)?;
            }
        }
        Ok(())
    }
}
