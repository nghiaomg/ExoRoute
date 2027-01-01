//! Verified snapshots of the live database, their retention, and the two
//! background workers that keep them current and watch the database file.
//!
//! A snapshot is written by `VACUUM INTO` through a read-only connection, then
//! reopened and integrity-checked before it is renamed into the backup
//! directory. Only files this module names (`exoroute-<millis>.sqlite3`) are
//! ever deleted by retention.

use crate::infra::storage::{Database, StorageError, database, fs_guard};
use rusqlite::OpenFlags;
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::sync::watch;

/// Directory beside the database file that holds snapshots.
const BACKUP_DIRECTORY: &str = "backups";
const SNAPSHOT_PREFIX: &str = "exoroute-";
const SNAPSHOT_SUFFIX: &str = ".sqlite3";
/// Snapshots kept. Older ones are removed after a new one is verified.
const SNAPSHOTS_KEPT: usize = 7;
const SNAPSHOT_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
const FILE_CHECK_INTERVAL: Duration = Duration::from_secs(5);

pub(crate) fn backup_directory_for(database: &Path) -> PathBuf {
    database
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."))
        .join(BACKUP_DIRECTORY)
}

fn is_snapshot_name(name: &std::ffi::OsStr) -> bool {
    let name = name.to_string_lossy();
    name.starts_with(SNAPSHOT_PREFIX) && name.ends_with(SNAPSHOT_SUFFIX)
}

/// Snapshot files in the backup directory, oldest first. Names carry a
/// zero-padded millisecond timestamp, so name order is creation order.
fn snapshot_files(directory: &Path) -> Result<Vec<PathBuf>, StorageError> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(StorageError::Io(error)),
    };
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry?;
        if !is_snapshot_name(&entry.file_name()) {
            continue;
        }
        if entry.file_type()?.is_file() {
            files.push(entry.path());
        }
    }
    files.sort();
    Ok(files)
}

/// Time since the newest snapshot was written, or `None` when there is none.
fn newest_snapshot_age(directory: &Path) -> Result<Option<Duration>, StorageError> {
    let mut newest: Option<SystemTime> = None;
    for file in snapshot_files(directory)? {
        let modified = fs::metadata(&file)?.modified()?;
        newest = Some(newest.map_or(modified, |current| current.max(modified)));
    }
    Ok(newest.and_then(|modified| SystemTime::now().duration_since(modified).ok()))
}

fn remove_oldest(directory: &Path, kept: usize) -> Result<(), StorageError> {
    let files = snapshot_files(directory)?;
    let excess = files.len().saturating_sub(kept);
    for file in files.into_iter().take(excess) {
        fs::remove_file(file)?;
    }
    Ok(())
}

/// Write, verify and publish one snapshot of the database at `database`.
/// Returns the path of the published snapshot.
pub(crate) fn create_snapshot(database: &Path) -> Result<PathBuf, StorageError> {
    let directory = backup_directory_for(database);
    crate::config::ensure_private_dir(&directory)?;
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| StorageError::Invalid("system clock is before 1970".to_owned()))?
        .as_millis();
    let name = format!("{SNAPSHOT_PREFIX}{millis:020}{SNAPSHOT_SUFFIX}");
    let destination = directory.join(&name);
    if fs::symlink_metadata(&destination).is_ok() {
        return Err(StorageError::Invalid(
            "a snapshot with the same timestamp already exists".to_owned(),
        ));
    }
    let temporary = directory.join(format!("{name}.tmp"));
    if let Err(error) = fs::remove_file(&temporary)
        && error.kind() != std::io::ErrorKind::NotFound
    {
        return Err(StorageError::Io(error));
    }
    if let Err(error) = write_verified(database, &temporary) {
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }
    fs::rename(&temporary, &destination)?;
    fs_guard::sync_directory(&directory);
    if let Err(error) = remove_oldest(&directory, SNAPSHOTS_KEPT) {
        tracing::warn!(%error, "could not remove old database snapshots");
    }
    Ok(destination)
}

fn write_verified(database: &Path, temporary: &Path) -> Result<(), StorageError> {
    {
        let source = database::open_connection(database, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let target = temporary
            .to_str()
            .ok_or_else(|| StorageError::Invalid("backup path is not valid UTF-8".to_owned()))?;
        source.execute("VACUUM INTO ?1", [target])?;
    }
    crate::config::ensure_private_file(temporary)?;
    let copy = database::open_connection(temporary, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    database::check_integrity(&copy)?;
    let versions: i64 = copy.query_row(
        "SELECT count(*) FROM meta WHERE key = 'storage_format_version'",
        [],
        |row| row.get(0),
    )?;
    if versions != 1 {
        return Err(StorageError::Invalid(
            "snapshot does not carry a storage format version".to_owned(),
        ));
    }
    Ok(())
}

/// Sleep for `wait`, or return `false` as soon as shutdown is signalled.
async fn wait_or_shutdown(wait: Duration, shutdown: &mut watch::Receiver<bool>) -> bool {
    tokio::select! {
        () = tokio::time::sleep(wait) => true,
        _ = shutdown.changed() => false,
    }
}

/// Take a snapshot at startup when the newest one is older than a day, then
/// once a day until shutdown. Stops when the database is found failed, because
/// a snapshot of a failed database would not be trustworthy.
pub async fn run_backup_schedule(database: Database, mut shutdown: watch::Receiver<bool>) {
    loop {
        let directory = backup_directory_for(database.path());
        let wait = match newest_snapshot_age(&directory) {
            Ok(Some(age)) => SNAPSHOT_INTERVAL.saturating_sub(age),
            Ok(None) => Duration::ZERO,
            Err(error) => {
                tracing::warn!(%error, "could not inspect database snapshots");
                SNAPSHOT_INTERVAL
            }
        };
        if !wait_or_shutdown(wait, &mut shutdown).await {
            return;
        }
        if !database.is_healthy() {
            tracing::error!("database snapshots stopped because the database failed");
            return;
        }
        match database.backup().await {
            Ok(path) => {
                tracing::info!(path = %path.display(), "created a verified database snapshot")
            }
            Err(error) => tracing::warn!(%error, "could not create a database snapshot"),
        }
    }
}

/// Check every few seconds that the database path still names the opened
/// file. Stops after the first failure, which also stops all writes.
pub async fn run_file_watch(database: Database, mut shutdown: watch::Receiver<bool>) {
    while wait_or_shutdown(FILE_CHECK_INTERVAL, &mut shutdown).await {
        if let Err(error) = database.verify_file().await {
            tracing::error!(%error, "database file check failed; writes are stopped until the database is restored");
            return;
        }
    }
}
