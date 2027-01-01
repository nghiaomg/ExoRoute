//! Inspection, salvage and restore of database files.
//!
//! Everything here works on files. The operator commands that call these
//! functions hold the database lock, so the server is stopped while a file is
//! restored. Damaged files are moved into a quarantine directory, never deleted.

use crate::infra::storage::{
    StorageError, Table,
    backup::{SnapshotKind, snapshot_files},
    database::{self, request_log_path_for},
    fs_guard, sql,
};
use rusqlite::{OpenFlags, TransactionBehavior};

/// Key of the single `admin_auth` row, as written by `infra::db`.
const ADMIN_AUTH_KEY: &str = "singleton";

/// Tables whose contents come from the file as it is now, when that file can
/// still be read: the admin credential and gateway API keys, with their
/// indexes, and the key-portal revocation list.
const CURRENT_SECURITY_TABLES: [Table; 5] = [
    Table::AdminAuth,
    Table::ApiKeys,
    Table::ApiKeyIndex,
    Table::ApiKeyTokenIndex,
    Table::KeyPortalRevokedSessions,
];

/// Tables a restore always empties: every admin session and refresh token is
/// ended, whatever the snapshot contained.
const SESSION_TABLES: [Table; 3] = [
    Table::AdminSessionFamilies,
    Table::AdminRefreshTokens,
    Table::SessionIndex,
];
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

const SALVAGE_BATCH_ROWS: usize = 512;
const RESTORE_TEMPORARY_SUFFIX: &str = ".restoring";

/// Per-table outcome of reading a database file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TableReport {
    pub table: &'static str,
    /// Rows counted (inspection) or copied (salvage).
    pub rows: u64,
    /// The first error met while reading the table, if any. A table with an
    /// error may be incomplete.
    pub error: Option<String>,
}

/// Integrity and per-table status of one database file.
#[derive(Debug)]
pub struct InspectReport {
    pub integrity: Result<(), String>,
    pub tables: Vec<TableReport>,
}

impl InspectReport {
    pub fn is_healthy(&self) -> bool {
        self.integrity.is_ok() && self.tables.iter().all(|table| table.error.is_none())
    }
}

/// Snapshot file with its kind and creation time.
#[derive(Clone, Debug)]
pub struct SnapshotInfo {
    pub path: PathBuf,
    pub kind: SnapshotKind,
    pub created_millis: u128,
    pub bytes: u64,
}

/// Count the rows of every table and run `quick_check`. Never writes.
pub fn inspect(path: &Path) -> Result<InspectReport, StorageError> {
    let connection = database::open_connection(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let integrity = database::check_integrity(&connection).map_err(|error| error.to_string());
    let tables = Table::ALL
        .iter()
        .map(|&table| {
            let count = connection.query_row(
                &format!("SELECT count(*) FROM {}", table.name()),
                [],
                |row| row.get::<_, i64>(0),
            );
            match count {
                Ok(rows) => TableReport {
                    table: table.name(),
                    rows: u64::try_from(rows).unwrap_or(0),
                    error: None,
                },
                Err(error) => TableReport {
                    table: table.name(),
                    rows: 0,
                    error: Some(error.to_string()),
                },
            }
        })
        .collect();
    Ok(InspectReport { integrity, tables })
}

/// Confirm that `path` opens, passes `quick_check` and carries a storage format version.
pub fn verify_database_file(path: &Path) -> Result<(), StorageError> {
    let connection = database::open_connection(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    database::check_integrity(&connection)?;
    let versions: i64 = connection.query_row(
        "SELECT count(*) FROM meta WHERE key = 'storage_format_version'",
        [],
        |row| row.get(0),
    )?;
    if versions != 1 {
        return Err(StorageError::Invalid(
            "the file does not carry a storage format version".to_owned(),
        ));
    }
    Ok(())
}

/// Copy every readable row of `source` into a new database at `destination`.
/// Each table is copied in key order until its first read error; the error and
/// the row count so far are reported. `destination` must not exist.
pub fn salvage(source: &Path, destination: &Path) -> Result<Vec<TableReport>, StorageError> {
    if fs::symlink_metadata(destination).is_ok() {
        return Err(StorageError::Invalid(format!(
            "salvage destination '{}' already exists",
            destination.display()
        )));
    }
    let reader = database::open_connection(source, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut writer = database::open_connection(
        destination,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
    )?;
    database::configure_writer(&writer)?;
    sql::create_schema(&writer)?;
    let mut reports = Vec::with_capacity(Table::ALL.len());
    for &table in Table::ALL {
        reports.push(copy_readable_rows(&reader, &mut writer, table)?);
    }
    fs_guard::secure_database_files(destination)?;
    Ok(reports)
}

fn copy_readable_rows(
    reader: &rusqlite::Connection,
    writer: &mut rusqlite::Connection,
    table: Table,
) -> Result<TableReport, StorageError> {
    let mut report = TableReport {
        table: table.name(),
        rows: 0,
        error: None,
    };
    let mut statement = match reader.prepare(&format!(
        "SELECT key, encoding, value FROM {} ORDER BY key",
        table.name()
    )) {
        Ok(statement) => statement,
        Err(error) => {
            report.error = Some(error.to_string());
            return Ok(report);
        }
    };
    let mut rows = match statement.query([]) {
        Ok(rows) => rows,
        Err(error) => {
            report.error = Some(error.to_string());
            return Ok(report);
        }
    };
    let mut finished = false;
    while !finished {
        let transaction =
            writer.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut in_batch = 0;
        while in_batch < SALVAGE_BATCH_ROWS {
            match rows.next() {
                Ok(Some(row)) => {
                    let key: String = match row.get(0) {
                        Ok(key) => key,
                        Err(error) => {
                            report.error = Some(error.to_string());
                            finished = true;
                            break;
                        }
                    };
                    let encoding: i64 = match row.get(1) {
                        Ok(encoding) => encoding,
                        Err(error) => {
                            report.error = Some(error.to_string());
                            finished = true;
                            break;
                        }
                    };
                    let value: Vec<u8> = match row.get(2) {
                        Ok(value) => value,
                        Err(error) => {
                            report.error = Some(error.to_string());
                            finished = true;
                            break;
                        }
                    };
                    let encoding = u8::try_from(encoding).map_err(|_| {
                        StorageError::Backend("stored encoding is out of range".to_owned())
                    })?;
                    sql::upsert(&transaction, table, &key, encoding, &value)?;
                    report.rows += 1;
                    in_batch += 1;
                }
                Ok(None) => {
                    finished = true;
                    break;
                }
                Err(error) => {
                    report.error = Some(error.to_string());
                    finished = true;
                    break;
                }
            }
        }
        transaction.commit()?;
    }
    Ok(report)
}

/// Whether a write-ahead log file beside `database` holds data. Copying only
/// the database file then leaves out its most recent commits.
pub fn has_pending_write_ahead_log(database: &Path) -> bool {
    let wal = fs_guard::sidecar(database, "-wal");
    fs::metadata(wal).is_ok_and(|metadata| metadata.len() > 0)
}

/// Snapshots in `backup_dir`, newest first, across both kinds.
pub fn list_snapshots(backup_dir: &Path) -> Result<Vec<SnapshotInfo>, StorageError> {
    let mut found = Vec::new();
    for kind in [
        SnapshotKind::Daily,
        SnapshotKind::Config,
        SnapshotKind::Manual,
    ] {
        for path in snapshot_files(backup_dir, kind)? {
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            let Some((_, created_millis)) = SnapshotKind::from_file_name(name) else {
                continue;
            };
            let bytes = fs::metadata(&path)?.len();
            found.push(SnapshotInfo {
                path,
                kind,
                created_millis,
                bytes,
            });
        }
    }
    found.sort_by_key(|snapshot| std::cmp::Reverse(snapshot.created_millis));
    Ok(found)
}

/// The newest snapshot that passes [`verify_database_file`].
pub fn newest_verified_snapshot(backup_dir: &Path) -> Result<Option<SnapshotInfo>, StorageError> {
    for snapshot in list_snapshots(backup_dir)? {
        if verify_database_file(&snapshot.path).is_ok() {
            return Ok(Some(snapshot));
        }
        tracing::warn!(path = %snapshot.path.display(), "skipping a snapshot that fails verification");
    }
    Ok(None)
}

fn quarantine_directory(backup_dir: &Path) -> Result<PathBuf, StorageError> {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| StorageError::Invalid("system clock is before 1970".to_owned()))?
        .as_millis();
    let directory = backup_dir.join("quarantine").join(format!("{millis:020}"));
    crate::config::ensure_private_dir(&directory)?;
    Ok(directory)
}

/// Move a file to `destination`, falling back to copy-sync-remove across
/// filesystems. The source is removed only after the copy is durable.
fn move_file(source: &Path, destination: &Path) -> Result<(), StorageError> {
    if fs::rename(source, destination).is_ok() {
        return Ok(());
    }
    fs::copy(source, destination)?;
    fs::File::open(destination)?.sync_all()?;
    fs::remove_file(source)?;
    Ok(())
}

/// Move the database file, its sidecars and its identity marker into
/// `quarantine`. Nothing is deleted.
fn move_aside(database: &Path, quarantine: &Path) -> Result<Vec<PathBuf>, StorageError> {
    let mut moved = Vec::new();
    for suffix in ["", "-wal", "-shm", ".identity"] {
        let source = fs_guard::sidecar(database, suffix);
        if fs::symlink_metadata(&source).is_err() {
            continue;
        }
        let name = source
            .file_name()
            .ok_or_else(|| StorageError::Invalid("database path has no file name".to_owned()))?;
        let destination = quarantine.join(name);
        move_file(&source, &destination)?;
        moved.push(destination);
    }
    Ok(moved)
}

/// Put `snapshot` in place of the database file. The caller must hold the
/// database lock and must already have moved the damaged files aside.
fn install_snapshot(snapshot: &Path, database: &Path) -> Result<(), StorageError> {
    let temporary = fs_guard::sidecar(database, RESTORE_TEMPORARY_SUFFIX);
    match fs::remove_file(&temporary) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(StorageError::Io(error)),
    }
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut output = options.open(&temporary)?;
    let mut input = fs::File::open(snapshot)?;
    std::io::copy(&mut input, &mut output)?;
    output.flush()?;
    output.sync_all()?;
    drop(output);
    crate::config::ensure_private_file(&temporary)?;
    fs::rename(&temporary, database)?;
    fs_guard::sync_directory(database.parent().unwrap_or_else(|| Path::new(".")));
    fs_guard::ensure_identity_marker(database)?;
    verify_database_file(database)
}

/// Take an operator snapshot into `backup_dir`. Retention never removes it.
pub fn manual_snapshot(database: &Path, backup_dir: &Path) -> Result<PathBuf, StorageError> {
    crate::infra::storage::backup::create_snapshot(database, backup_dir, SnapshotKind::Manual)
}

/// Result of a restore or recovery.
#[derive(Debug)]
pub struct RestoreOutcome {
    pub snapshot: PathBuf,
    /// Directory holding the damaged files that were moved aside.
    pub quarantine: PathBuf,
    /// Readable rows recovered from the damaged file, when one was present.
    pub salvaged: Option<Vec<TableReport>>,
    /// True when the current file could not be read, so the restored gateway
    /// keys may have been revoked or rotated after the snapshot and must be
    /// rotated by the operator. The admin is also forced to change the password.
    pub key_rotation_required: bool,
}

/// Bring the restored file up to date on everything a restore must not bring
/// back. Sessions and refresh tokens are always ended. When `current` (the
/// file that was moved aside) still passes its checks, the admin credential,
/// gateway API keys and revocation list are copied from it, so a password
/// change, key deletion, disable or rotation made after the snapshot stays in
/// effect. Otherwise the admin must change the password, and the function
/// returns `true` so the caller can tell the operator to rotate every key.
fn keep_current_security_state(
    restored: &Path,
    current: Option<&Path>,
) -> Result<bool, StorageError> {
    let readable = match current {
        Some(path) => verify_database_file(path).is_ok().then_some(path),
        None => None,
    };
    let mut connection = database::open_connection(restored, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    if let Some(path) = readable {
        connection.execute("ATTACH DATABASE ?1 AS current", [path.to_string_lossy()])?;
    }
    let result = apply_security_state(&mut connection, readable.is_some());
    if readable.is_some() {
        connection.execute("DETACH DATABASE current", [])?;
    }
    result
}

fn apply_security_state(
    connection: &mut rusqlite::Connection,
    copy_current: bool,
) -> Result<bool, StorageError> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    for table in SESSION_TABLES {
        sql::clear_table(&transaction, table)?;
    }
    if copy_current {
        for table in CURRENT_SECURITY_TABLES {
            transaction.execute(&format!("DELETE FROM main.{}", table.name()), [])?;
            transaction.execute(
                &format!(
                    "INSERT INTO main.{name} (key, encoding, value, checksum) \
                     SELECT key, encoding, value, checksum FROM current.{name}",
                    name = table.name()
                ),
                [],
            )?;
        }
        transaction.commit()?;
        return Ok(false);
    }
    // No readable current file: the restored credential may be one that was
    // changed or revoked since the snapshot, so it must be replaced at login.
    let mut auth = sql::get_value::<crate::infra::storage::Record>(
        &transaction,
        Table::AdminAuth,
        ADMIN_AUTH_KEY,
    )?;
    if let Some(record) = auth.as_mut() {
        record.insert(
            "must_change_password",
            crate::infra::storage::Field::Bool(true),
        );
        sql::put_value(&transaction, Table::AdminAuth, ADMIN_AUTH_KEY, record)?;
    }
    transaction.commit()?;
    Ok(true)
}

/// Replace the database with `snapshot`, keeping the current files in
/// quarantine. The caller must hold the database lock.
pub fn restore_snapshot(
    database: &Path,
    backup_dir: &Path,
    snapshot: &Path,
) -> Result<RestoreOutcome, StorageError> {
    verify_database_file(snapshot)?;
    let quarantine = quarantine_directory(backup_dir)?;
    let current_readable = verify_database_file(database).is_ok();
    move_aside(database, &quarantine)?;
    install_snapshot(snapshot, database)?;
    let current = match current_readable {
        true => Some(quarantined_current(database, &quarantine)?),
        false => None,
    };
    let key_rotation_required = keep_current_security_state(database, current.as_deref())?;
    Ok(RestoreOutcome {
        snapshot: snapshot.to_path_buf(),
        quarantine,
        salvaged: None,
        key_rotation_required,
    })
}

/// Outcome of [`recover`].
#[derive(Debug)]
pub enum RecoverOutcome {
    /// Both files are readable and pass their checks, so nothing changed.
    Healthy,
    /// Only the request-log file was damaged; it was moved to this quarantine
    /// directory and the next open starts an empty one.
    RequestLogsReset(PathBuf),
    Restored(RestoreOutcome),
}

/// Where [`move_aside`] put the database file itself.
fn quarantined_current(database: &Path, quarantine: &Path) -> Result<PathBuf, StorageError> {
    let name = database
        .file_name()
        .ok_or_else(|| StorageError::Invalid("database path has no file name".to_owned()))?;
    Ok(quarantine.join(name))
}

/// Whether the request-log file exists and passes its integrity check.
fn request_logs_healthy(requests: &Path) -> bool {
    fs::symlink_metadata(requests).is_ok()
        && inspect(requests).is_ok_and(|report| report.integrity.is_ok())
}

/// Recover a database that failed its checks, or that is missing.
///
/// Order matters: the readable rows of the damaged file are salvaged first,
/// then the damaged files are moved to quarantine, and only then is the
/// newest verified snapshot put in place. If no verified snapshot exists, the
/// damaged files are left where they were.
pub fn recover(
    database: &Path,
    backup_dir: &Path,
    force: bool,
) -> Result<RecoverOutcome, StorageError> {
    let present = fs::symlink_metadata(database).is_ok();
    let main_healthy = present && verify_database_file(database).is_ok();
    let requests = request_log_path_for(database)?;
    let requests_healthy = request_logs_healthy(&requests);
    if main_healthy && !force {
        if requests_healthy {
            return Ok(RecoverOutcome::Healthy);
        }
        let quarantine = quarantine_directory(backup_dir)?;
        move_aside(&requests, &quarantine)?;
        return Ok(RecoverOutcome::RequestLogsReset(quarantine));
    }
    let snapshot = newest_verified_snapshot(backup_dir)?.ok_or_else(|| {
        StorageError::Invalid(format!(
            "no verified snapshot in '{}'; nothing can be restored",
            backup_dir.display()
        ))
    })?;
    let quarantine = quarantine_directory(backup_dir)?;
    let salvaged = if present {
        Some(salvage(database, &quarantine.join("salvaged.sqlite3"))?)
    } else {
        None
    };
    let current = match main_healthy {
        true => Some(quarantined_current(database, &quarantine)?),
        false => None,
    };
    move_aside(database, &quarantine)?;
    install_snapshot(&snapshot.path, database)?;
    let key_rotation_required = keep_current_security_state(database, current.as_deref())?;
    // A damaged request-log file is moved aside too; the next open starts an
    // empty one. Its rows are telemetry and stay in quarantine.
    if !requests_healthy {
        move_aside(&requests, &quarantine)?;
    }
    Ok(RecoverOutcome::Restored(RestoreOutcome {
        snapshot: snapshot.path.clone(),
        quarantine,
        salvaged,
        key_rotation_required,
    }))
}
