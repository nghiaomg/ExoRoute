//! SQLite database lifecycle: open, schema and version bootstrap, bounded
//! reader and writer gates, and the one-time import of a legacy LMDB store.
//!
//! One writer connection serializes every write transaction, so batches commit
//! in order. A fixed pool of read-only connections serves reads concurrently;
//! in WAL mode readers never block the writer. Record access lives in
//! `read_txn.rs` and `write_txn.rs`; filesystem checks live in `fs_guard.rs`.

use crate::infra::storage::{
    ReadTxn, StorageError, Table, WriteTxn, fs_guard, legacy_lmdb, snapshot, sql,
};
use rusqlite::{Connection, OpenFlags, TransactionBehavior};
#[cfg(test)]
use std::path::PathBuf;
use std::{
    path::Path,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{sync::Semaphore, task};

/// Maximum storage operations (reads, writes and snapshot work) in flight at
/// once. Beyond this the caller gets `StorageError::Busy` instead of queueing.
pub(super) const MAX_DATABASE_OPERATIONS: usize = 64;
/// Read-only connections available to concurrent reads.
const READER_CONNECTIONS: usize = 4;
const BUSY_TIMEOUT: Duration = Duration::from_secs(5);
/// Per-connection page cache, in KiB (a negative `cache_size` is KiB).
const CACHE_SIZE_KIB: i64 = -8 * 1024;
/// WAL file size kept on disk after a checkpoint, in bytes.
const JOURNAL_SIZE_LIMIT: i64 = 64 * 1024 * 1024;

pub(super) struct DatabaseInner {
    #[cfg(test)]
    path: PathBuf,
    writer: Mutex<Connection>,
    writer_gate: Arc<Semaphore>,
    readers: Mutex<Vec<Connection>>,
    reader_gate: Arc<Semaphore>,
    operation_slots: Arc<Semaphore>,
}

impl DatabaseInner {
    fn take_reader(&self) -> Result<Connection, StorageError> {
        self.readers
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .pop()
            .ok_or(StorageError::Busy)
    }

    fn return_reader(&self, connection: Connection) {
        self.readers
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .push(connection);
    }
}

/// A shared handle to the open database. Cloning is cheap and the intended way
/// to pass database access across handlers and workers.
#[derive(Clone)]
pub struct Database {
    inner: Arc<DatabaseInner>,
}

impl Database {
    /// Open the database at `path`, creating it when missing. When the file
    /// does not exist yet and a legacy LMDB store sits beside it, the legacy
    /// data is imported first (see `legacy_lmdb`).
    pub async fn open(path: &Path) -> Result<Self, StorageError> {
        let path = path.to_path_buf();
        let inner = task::spawn_blocking(move || open_blocking(&path))
            .await
            .map_err(|error| StorageError::Task(format!("could not open database: {error}")))??;
        Ok(Self {
            inner: Arc::new(inner),
        })
    }

    #[cfg(test)]
    pub fn path(&self) -> &Path {
        &self.inner.path
    }

    /// How many storage operations currently hold an operation slot. Shutdown
    /// reads this to report work that the runtime deadline is about to abandon.
    pub(crate) fn active_operations(&self) -> usize {
        MAX_DATABASE_OPERATIONS.saturating_sub(self.inner.operation_slots.available_permits())
    }

    pub async fn snapshot_entries(
        &self,
        include_request_logs: bool,
        max_bytes: usize,
    ) -> Result<Vec<super::SnapshotEntry>, StorageError> {
        self.read(move |transaction| transaction.snapshot_entries(include_request_logs, max_bytes))
            .await
    }

    pub async fn replace_snapshot_entries(
        &self,
        entries: Vec<super::SnapshotEntry>,
    ) -> Result<(), StorageError> {
        let slot = self
            .inner
            .operation_slots
            .clone()
            .try_acquire_owned()
            .map_err(|_| StorageError::Busy)?;
        let entries = task::spawn_blocking(move || {
            let _slot = slot;
            snapshot::validate_snapshot_entries(&entries)?;
            Ok::<_, StorageError>(entries)
        })
        .await
        .map_err(|error| {
            StorageError::Task(format!("snapshot validation task failed: {error}"))
        })??;
        self.write(move |transaction| transaction.replace_snapshot_entries(&entries))
            .await
    }

    /// Run a read-only operation on a pooled reader connection inside one
    /// deferred transaction, so every scan in `operation` sees one snapshot.
    pub async fn read<R, F>(&self, operation: F) -> Result<R, StorageError>
    where
        R: Send + 'static,
        F: for<'view, 'env> FnOnce(&ReadTxn<'view, 'env>) -> Result<R, StorageError>
            + Send
            + 'static,
    {
        let slot = self
            .inner
            .operation_slots
            .clone()
            .try_acquire_owned()
            .map_err(|_| StorageError::Busy)?;
        let reader_permit = self
            .inner
            .reader_gate
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| StorageError::Busy)?;
        let inner = self.inner.clone();
        task::spawn_blocking(move || {
            let _slot = slot;
            let _reader_permit = reader_permit;
            let mut connection = inner.take_reader()?;
            let result = match connection.transaction_with_behavior(TransactionBehavior::Deferred) {
                Ok(transaction) => {
                    let view = ReadTxn {
                        transaction: &transaction,
                    };
                    operation(&view)
                }
                Err(error) => Err(StorageError::from(error)),
            };
            inner.return_reader(connection);
            result
        })
        .await
        .map_err(|error| StorageError::Task(format!("database reader task failed: {error}")))?
    }

    /// Run a write operation in one immediate transaction on the writer
    /// connection. The transaction commits only if `operation` succeeds.
    pub async fn write<R, F>(&self, operation: F) -> Result<R, StorageError>
    where
        R: Send + 'static,
        F: for<'view, 'env> Fn(&mut WriteTxn<'view, 'env>) -> Result<R, StorageError>
            + Send
            + Sync
            + 'static,
    {
        let slot = self
            .inner
            .operation_slots
            .clone()
            .try_acquire_owned()
            .map_err(|_| StorageError::Busy)?;
        let writer_permit = self
            .inner
            .writer_gate
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| StorageError::Busy)?;
        let inner = self.inner.clone();
        task::spawn_blocking(move || {
            let _slot = slot;
            let _writer_permit = writer_permit;
            let mut connection = inner
                .writer
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let transaction =
                connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let result = {
                let mut view = WriteTxn {
                    transaction: &transaction,
                };
                operation(&mut view)
            };
            match result {
                Ok(value) => {
                    transaction.commit()?;
                    Ok(value)
                }
                // Dropping the transaction rolls it back.
                Err(error) => Err(error),
            }
        })
        .await
        .map_err(|error| StorageError::Task(format!("database writer task failed: {error}")))?
    }
}

#[cfg(test)]
impl Database {
    pub async fn open_for_test(path: &Path) -> Result<Self, StorageError> {
        Self::open(path).await
    }
}

fn open_blocking(path: &Path) -> Result<DatabaseInner, StorageError> {
    fs_guard::prepare_database_path(path)?;
    if !path.exists() {
        legacy_lmdb::import_if_present(path)?;
    }
    let mut writer = open_connection(
        path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
    )?;
    configure_writer(&writer)?;
    sql::create_schema(&writer)?;
    bootstrap_storage_version(&mut writer)?;
    let mut readers = Vec::with_capacity(READER_CONNECTIONS);
    for _ in 0..READER_CONNECTIONS {
        let reader = open_connection(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        configure_reader(&reader)?;
        readers.push(reader);
    }
    fs_guard::secure_database_files(path)?;
    Ok(DatabaseInner {
        #[cfg(test)]
        path: path.to_path_buf(),
        writer: Mutex::new(writer),
        writer_gate: Arc::new(Semaphore::new(1)),
        readers: Mutex::new(readers),
        reader_gate: Arc::new(Semaphore::new(READER_CONNECTIONS)),
        operation_slots: Arc::new(Semaphore::new(MAX_DATABASE_OPERATIONS)),
    })
}

/// Open one connection with the common flags. Each connection is used by one
/// thread at a time, so SQLite's per-connection mutex is not needed.
pub(super) fn open_connection(path: &Path, flags: OpenFlags) -> Result<Connection, StorageError> {
    Connection::open_with_flags(path, flags | OpenFlags::SQLITE_OPEN_NO_MUTEX)
        .map_err(StorageError::from)
}

pub(super) fn configure_writer(connection: &Connection) -> Result<(), StorageError> {
    connection.busy_timeout(BUSY_TIMEOUT)?;
    connection.pragma_update(None, "journal_mode", "WAL")?;
    connection.pragma_update(None, "synchronous", "NORMAL")?;
    connection.pragma_update(None, "journal_size_limit", JOURNAL_SIZE_LIMIT)?;
    connection.pragma_update(None, "cache_size", CACHE_SIZE_KIB)?;
    Ok(())
}

fn configure_reader(connection: &Connection) -> Result<(), StorageError> {
    connection.busy_timeout(BUSY_TIMEOUT)?;
    connection.pragma_update(None, "cache_size", CACHE_SIZE_KIB)?;
    connection.pragma_update(None, "query_only", true)?;
    Ok(())
}

/// Stored-format gate. An empty database is stamped with the current revision.
/// Any readable revision (every released revision, plus a withdrawn pre-release
/// one) is re-stamped, because each revision is additive. Anything else is
/// refused, so an older build never misreads a newer database.
fn bootstrap_storage_version(connection: &mut Connection) -> Result<(), StorageError> {
    use super::{STORAGE_FORMAT_VERSION, is_readable_storage_version};
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let current_version: Option<u32> =
        sql::get_value(&transaction, Table::Meta, "storage_format_version")?;
    match current_version {
        Some(version) if version == STORAGE_FORMAT_VERSION => {}
        Some(version) if is_readable_storage_version(version) => {
            sql::put_value(
                &transaction,
                Table::Meta,
                "storage_format_version",
                &STORAGE_FORMAT_VERSION,
            )?;
        }
        Some(version) => {
            return Err(StorageError::Invalid(format!(
                "storage format {version} is newer than this ExoRoute build or unsupported"
            )));
        }
        None => {
            sql::put_value(
                &transaction,
                Table::Meta,
                "storage_format_version",
                &STORAGE_FORMAT_VERSION,
            )?;
        }
    }
    transaction.commit()?;
    Ok(())
}
