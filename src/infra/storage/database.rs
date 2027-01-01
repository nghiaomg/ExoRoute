//! SQLite database lifecycle: open, schema and version bootstrap, bounded
//! reader and writer gates, and the one-time import of a legacy LMDB store.
//!
//! One writer connection serializes every write transaction, so batches commit
//! in order. A fixed pool of read-only connections serves reads concurrently;
//! in WAL mode readers never block the writer. Record access lives in
//! `read_txn.rs` and `write_txn.rs`; filesystem checks live in `fs_guard.rs`.

use crate::infra::storage::{
    ReadTxn, StorageError, Table, WriteTxn, backup, fs_guard, legacy_lmdb, snapshot, sql,
};
use rusqlite::{Connection, OpenFlags, TransactionBehavior};
use std::{
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::Duration,
};
use tokio::{sync::Semaphore, task};

use super::backup::SnapshotKind;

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

/// One open SQLite file: its writer connection, its read-only pool and the
/// identity it had when it was opened.
pub(super) struct FileStore {
    path: PathBuf,
    /// Identity of the file opened at startup. A different file at `path` means
    /// the database was replaced underneath this process.
    file_key: fs_guard::FileKey,
    writer: Mutex<Connection>,
    readers: Mutex<Vec<Connection>>,
}

impl FileStore {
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

pub(super) struct DatabaseInner {
    /// Configuration, usage and everything except request logs.
    main: FileStore,
    /// Request logs and their index, in a second file beside `main`.
    requests: FileStore,
    /// Set once an integrity failure or a file replacement is seen. Every later
    /// operation fails until the process is restarted against a restored file.
    failed: AtomicBool,
    backup_dir: PathBuf,
    /// Set by a committed write that is not telemetry, i.e. a configuration
    /// change. `last_change_ms` is the Unix time of the latest one.
    configuration_dirty: AtomicBool,
    last_change_ms: AtomicU64,
    /// One gate serializes writes to both files, so a write that touches both
    /// runs in a fixed order and no two writers interleave.
    writer_gate: Arc<Semaphore>,
    /// Bounds concurrent reads. Each read takes one reader from each file, so
    /// the gate has one permit per pooled reader.
    reader_gate: Arc<Semaphore>,
    operation_slots: Arc<Semaphore>,
}

impl DatabaseInner {
    fn note_outcome<T>(&self, outcome: &Result<T, StorageError>) {
        if matches!(outcome, Err(StorageError::Corrupt(_))) {
            self.failed.store(true, Ordering::Release);
        }
    }

    fn mark_configuration_change(&self) {
        self.configuration_dirty.store(true, Ordering::Release);
        self.last_change_ms
            .store(unix_millis_now(), Ordering::Release);
    }

    fn ensure_healthy(&self) -> Result<(), StorageError> {
        if self.failed.load(Ordering::Acquire) {
            return Err(StorageError::Corrupt(
                "the database stopped after an integrity failure; restart ExoRoute after restoring a backup".to_owned(),
            ));
        }
        Ok(())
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
        let backup_dir = backup::default_backup_dir(path);
        Self::open_with_backup_dir(path, &backup_dir).await
    }

    /// Open the database at `path` with snapshots written to `backup_dir`.
    pub async fn open_with_backup_dir(
        path: &Path,
        backup_dir: &Path,
    ) -> Result<Self, StorageError> {
        let path = path.to_path_buf();
        let backup_dir = backup_dir.to_path_buf();
        let inner = task::spawn_blocking(move || open_blocking(&path, backup_dir))
            .await
            .map_err(|error| StorageError::Task(format!("could not open database: {error}")))??;
        Ok(Self {
            inner: Arc::new(inner),
        })
    }

    pub fn path(&self) -> &Path {
        &self.inner.main.path
    }

    /// Path of the request-log file.
    pub fn request_log_path(&self) -> &Path {
        &self.inner.requests.path
    }

    pub fn backup_directory(&self) -> &Path {
        &self.inner.backup_dir
    }

    /// True once configuration writes have been quiet for `debounce`, and at
    /// least one of them has not yet been captured by a snapshot.
    pub fn configuration_settled(&self, debounce: Duration) -> bool {
        self.inner.configuration_dirty.load(Ordering::Acquire)
            && unix_millis_now().saturating_sub(self.inner.last_change_ms.load(Ordering::Acquire))
                >= u64::try_from(debounce.as_millis()).unwrap_or(u64::MAX)
    }

    pub fn clear_configuration_change(&self) {
        self.inner
            .configuration_dirty
            .store(false, Ordering::Release);
    }

    /// False once an integrity failure or a file replacement has been seen.
    /// Readiness reports not-ready while this is false.
    pub fn is_healthy(&self) -> bool {
        !self.inner.failed.load(Ordering::Acquire)
    }

    /// Check that the database path still names the file opened at startup.
    /// Marks the database failed when it does not.
    pub async fn verify_file(&self) -> Result<(), StorageError> {
        let inner = self.inner.clone();
        task::spawn_blocking(move || {
            let outcome = fs_guard::verify_file_key(&inner.main.path, inner.main.file_key)
                .and_then(|()| {
                    fs_guard::verify_file_key(&inner.requests.path, inner.requests.file_key)
                });
            inner.note_outcome(&outcome);
            outcome
        })
        .await
        .map_err(|error| StorageError::Task(format!("file identity check failed: {error}")))?
    }

    /// Write a verified snapshot of the database into the backup directory
    /// beside it. The snapshot is read through its own read-only connection, so
    /// writes keep running while it is taken.
    pub async fn backup(&self) -> Result<PathBuf, StorageError> {
        self.snapshot(SnapshotKind::Daily).await
    }

    /// Write a verified snapshot of the given kind. See [`Database::backup`].
    pub async fn snapshot(&self, kind: SnapshotKind) -> Result<PathBuf, StorageError> {
        self.inner.ensure_healthy()?;
        let slot = self
            .inner
            .operation_slots
            .clone()
            .try_acquire_owned()
            .map_err(|_| StorageError::Busy)?;
        let path = self.inner.main.path.clone();
        let directory = self.inner.backup_dir.clone();
        task::spawn_blocking(move || {
            let _slot = slot;
            backup::create_snapshot(&path, &directory, kind)
        })
        .await
        .map_err(|error| StorageError::Task(format!("backup task failed: {error}")))?
    }

    /// Move every committed page from the write-ahead log into the main file
    /// and empty the log. Right after this, the main file alone is a complete
    /// copy of the database. Returns `Busy` when readers kept the log from being
    /// emptied; the caller retries later.
    pub async fn checkpoint(&self) -> Result<(), StorageError> {
        self.inner.ensure_healthy()?;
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
            let connection = inner
                .main
                .writer
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let (busy, _, _): (i64, i64, i64) =
                connection.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |row| {
                    Ok((row.get(0)?, row.get(1)?, row.get(2)?))
                })?;
            if busy == 0 {
                Ok(())
            } else {
                Err(StorageError::Busy)
            }
        })
        .await
        .map_err(|error| StorageError::Task(format!("checkpoint task failed: {error}")))?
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
        self.inner.ensure_healthy()?;
        let inner = self.inner.clone();
        task::spawn_blocking(move || {
            let _slot = slot;
            let _reader_permit = reader_permit;
            let mut main = inner.main.take_reader()?;
            let mut requests = match inner.requests.take_reader() {
                Ok(connection) => connection,
                Err(error) => {
                    inner.main.return_reader(main);
                    return Err(error);
                }
            };
            let result = read_both(&mut main, &mut requests, operation);
            inner.note_outcome(&result);
            inner.main.return_reader(main);
            inner.requests.return_reader(requests);
            result
        })
        .await
        .map_err(|error| StorageError::Task(format!("database reader task failed: {error}")))?
    }

    /// Run a write operation in one immediate transaction on the writer
    /// connection. The transaction commits only if `operation` succeeds. A
    /// committed write marks the configuration as changed for the snapshot
    /// schedule.
    pub async fn write<R, F>(&self, operation: F) -> Result<R, StorageError>
    where
        R: Send + 'static,
        F: for<'view, 'env> Fn(&mut WriteTxn<'view, 'env>) -> Result<R, StorageError>
            + Send
            + Sync
            + 'static,
    {
        self.write_tracked(operation, true).await
    }

    /// Like [`Database::write`], for high-volume bookkeeping such as request
    /// logs and usage counters. These writes do not trigger configuration
    /// snapshots.
    pub async fn write_untracked<R, F>(&self, operation: F) -> Result<R, StorageError>
    where
        R: Send + 'static,
        F: for<'view, 'env> Fn(&mut WriteTxn<'view, 'env>) -> Result<R, StorageError>
            + Send
            + Sync
            + 'static,
    {
        self.write_tracked(operation, false).await
    }

    async fn write_tracked<R, F>(&self, operation: F, tracked: bool) -> Result<R, StorageError>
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
        self.inner.ensure_healthy()?;
        let inner = self.inner.clone();
        task::spawn_blocking(move || {
            let _slot = slot;
            let _writer_permit = writer_permit;
            let mut main = inner
                .main
                .writer
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let mut requests = inner
                .requests
                .writer
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let outcome = write_both(&mut main, &mut requests, operation);
            inner.note_outcome(&outcome);
            if tracked && outcome.is_ok() {
                inner.mark_configuration_change();
            }
            outcome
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

fn unix_millis_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX)
        })
}

/// Run `operation` against one read transaction per file. Both transactions
/// are deferred and end when the function returns.
fn read_both<R>(
    main: &mut Connection,
    requests: &mut Connection,
    operation: impl FnOnce(&ReadTxn<'_, '_>) -> Result<R, StorageError>,
) -> Result<R, StorageError> {
    let main_tx = main.transaction_with_behavior(TransactionBehavior::Deferred)?;
    let requests_tx = requests.transaction_with_behavior(TransactionBehavior::Deferred)?;
    let view = ReadTxn {
        transaction: &main_tx,
        request_logs: &requests_tx,
    };
    operation(&view)
}

/// Run `operation` in one immediate transaction per file and commit both only
/// when it succeeds. The request-log file commits second: if that commit fails
/// after the main file committed, the error is reported and the two files may
/// disagree about that one operation. Request logs are derived telemetry.
fn write_both<R>(
    main: &mut Connection,
    requests: &mut Connection,
    operation: impl FnOnce(&mut WriteTxn<'_, '_>) -> Result<R, StorageError>,
) -> Result<R, StorageError> {
    let main_tx = main.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let requests_tx = requests.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let result = {
        let mut view = WriteTxn {
            transaction: &main_tx,
            request_logs: &requests_tx,
        };
        operation(&mut view)
    };
    match result {
        // A failed commit leaves nothing behind; dropping an uncommitted
        // transaction rolls it back.
        Ok(value) => {
            main_tx.commit()?;
            requests_tx.commit()?;
            Ok(value)
        }
        Err(error) => Err(error),
    }
}

/// Path of the request-log file: the database file name with `.requests`
/// before its extension, in the same directory.
pub fn request_log_path_for(path: &Path) -> Result<PathBuf, StorageError> {
    let stem = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .ok_or_else(|| StorageError::Invalid("database file name is not valid UTF-8".to_owned()))?;
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("sqlite3");
    Ok(path.with_file_name(format!("{stem}.requests.{extension}")))
}

/// Open one SQLite file for read and write: identity checks, integrity check,
/// schema, checksum backfill, and the reader pool. Returns the writer, the
/// readers and the file identity.
fn open_file(
    path: &Path,
    legacy_import_allowed: bool,
) -> Result<(Connection, Vec<Connection>, fs_guard::FileKey), StorageError> {
    fs_guard::prepare_database_path(path)?;
    fs_guard::check_identity_marker(path)?;
    if legacy_import_allowed && !path.exists() {
        legacy_lmdb::import_if_present(path)?;
    }
    let mut writer = open_connection(
        path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
    )?;
    // Checked before any write, so a damaged file is reported and left as it is.
    check_integrity(&writer)?;
    configure_writer(&writer)?;
    sql::create_schema(&writer)?;
    sql::backfill_checksums(&mut writer)?;
    fs_guard::ensure_identity_marker(path)?;
    let file_key = fs_guard::file_key(path)?;
    let mut readers = Vec::with_capacity(READER_CONNECTIONS);
    for _ in 0..READER_CONNECTIONS {
        let reader = open_connection(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        configure_reader(&reader)?;
        readers.push(reader);
    }
    fs_guard::secure_database_files(path)?;
    Ok((writer, readers, file_key))
}

fn open_blocking(path: &Path, backup_dir: PathBuf) -> Result<DatabaseInner, StorageError> {
    let requests_path = request_log_path_for(path)?;
    let (mut main_writer, main_readers, main_key) = open_file(path, true)?;
    // The request-log file opens second so a failure leaves both files as they
    // were; it never imports legacy data, which belongs to the main file.
    let (mut requests_writer, requests_readers, requests_key) = open_file(&requests_path, false)?;
    bootstrap_storage_version(&mut main_writer)?;
    super::request_log_split::move_legacy_rows(&mut main_writer, &mut requests_writer)?;
    Ok(DatabaseInner {
        main: FileStore {
            path: path.to_path_buf(),
            file_key: main_key,
            writer: Mutex::new(main_writer),
            readers: Mutex::new(main_readers),
        },
        requests: FileStore {
            path: requests_path,
            file_key: requests_key,
            writer: Mutex::new(requests_writer),
            readers: Mutex::new(requests_readers),
        },
        failed: AtomicBool::new(false),
        backup_dir,
        configuration_dirty: AtomicBool::new(false),
        last_change_ms: AtomicU64::new(0),
        writer_gate: Arc::new(Semaphore::new(1)),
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

/// Run `PRAGMA quick_check` and require a single `ok`. Each row it reports is
/// a separate fault, so the first few are included in the error.
pub(super) fn check_integrity(connection: &Connection) -> Result<(), StorageError> {
    let mut statement = connection.prepare("PRAGMA quick_check")?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<String>>>()?;
    if rows.len() == 1 && rows[0] == "ok" {
        return Ok(());
    }
    let findings = rows.iter().take(3).cloned().collect::<Vec<_>>().join("; ");
    Err(StorageError::Corrupt(format!(
        "quick_check failed: {}",
        findings.chars().take(300).collect::<String>()
    )))
}

pub(super) fn configure_writer(connection: &Connection) -> Result<(), StorageError> {
    connection.busy_timeout(BUSY_TIMEOUT)?;
    connection.pragma_update(None, "journal_mode", "WAL")?;
    // FULL makes every commit durable across power loss. Measured on this
    // machine, a single-row commit costs p50 0.09 ms instead of 0.03 ms.
    connection.pragma_update(None, "synchronous", "FULL")?;
    // macOS `fsync` does not flush the drive cache; `fullfsync` does.
    #[cfg(target_os = "macos")]
    connection.pragma_update(None, "fullfsync", true)?;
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
