//! Verified snapshots of the live database, their retention, and the
//! background worker that takes them and watches the database file.
//!
//! A snapshot is written by `VACUUM INTO` through a read-only connection, then
//! reopened and integrity-checked before it is renamed into the backup
//! directory. Retention only deletes files whose names this module creates
//! (`exoroute-<millis>.sqlite3` for daily snapshots and
//! `config-<millis>.sqlite3` for configuration snapshots).

use crate::infra::storage::{Database, StorageError, database, fs_guard};
use rusqlite::OpenFlags;
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::watch;

/// Directory used when `EXOROUTE_BACKUP_DIR` is not set: beside the database.
const DEFAULT_BACKUP_DIRECTORY: &str = "backups";
const SNAPSHOT_SUFFIX: &str = ".sqlite3";
const DAILY_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
/// A configuration snapshot waits this long after the last change, so a burst
/// of edits produces one snapshot.
const CONFIG_DEBOUNCE: Duration = Duration::from_secs(60);
/// Configuration snapshots are at least this far apart.
const CONFIG_MIN_INTERVAL: Duration = Duration::from_secs(5 * 60);
const CONFIG_POLL: Duration = Duration::from_secs(15);
const FILE_CHECK_INTERVAL: Duration = Duration::from_secs(5);

/// The two kinds of snapshot. Each kind has its own retention, so frequent
/// configuration snapshots cannot push out the daily ones.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SnapshotKind {
    Daily,
    Config,
    /// Taken by an operator. Retention never removes these.
    Manual,
}

impl SnapshotKind {
    pub fn prefix(self) -> &'static str {
        match self {
            SnapshotKind::Daily => "exoroute-",
            SnapshotKind::Config => "config-",
            SnapshotKind::Manual => "manual-",
        }
    }

    /// Snapshots of this kind kept after each new one is verified.
    pub fn kept(self) -> usize {
        match self {
            SnapshotKind::Daily => 7,
            SnapshotKind::Config => 20,
            SnapshotKind::Manual => usize::MAX,
        }
    }

    pub fn from_file_name(name: &str) -> Option<(SnapshotKind, u128)> {
        let stem = name.strip_suffix(SNAPSHOT_SUFFIX)?;
        for kind in [
            SnapshotKind::Daily,
            SnapshotKind::Config,
            SnapshotKind::Manual,
        ] {
            if let Some(millis) = stem.strip_prefix(kind.prefix())
                && let Ok(millis) = millis.parse::<u128>()
            {
                return Some((kind, millis));
            }
        }
        None
    }
}

/// Backup directory for a database when no override is configured.
pub fn default_backup_dir(database: &Path) -> PathBuf {
    database
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."))
        .join(DEFAULT_BACKUP_DIRECTORY)
}

/// Snapshot files of one kind, oldest first. Names carry a zero-padded
/// millisecond timestamp, so name order is creation order.
pub(crate) fn snapshot_files(
    directory: &Path,
    kind: SnapshotKind,
) -> Result<Vec<PathBuf>, StorageError> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(StorageError::Io(error)),
    };
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry?;
        let name = entry.file_name();
        let matches = name
            .to_str()
            .and_then(SnapshotKind::from_file_name)
            .is_some_and(|(found, _)| found == kind);
        if matches && entry.file_type()?.is_file() {
            files.push(entry.path());
        }
    }
    files.sort();
    Ok(files)
}

/// Time since the newest snapshot of `kind` was written, if there is one.
fn newest_snapshot_age(
    directory: &Path,
    kind: SnapshotKind,
) -> Result<Option<Duration>, StorageError> {
    let mut newest: Option<SystemTime> = None;
    for file in snapshot_files(directory, kind)? {
        let modified = fs::metadata(&file)?.modified()?;
        newest = Some(newest.map_or(modified, |current| current.max(modified)));
    }
    Ok(newest.and_then(|modified| SystemTime::now().duration_since(modified).ok()))
}

fn remove_oldest(directory: &Path, kind: SnapshotKind) -> Result<(), StorageError> {
    let files = snapshot_files(directory, kind)?;
    let excess = files.len().saturating_sub(kind.kept());
    for file in files.into_iter().take(excess) {
        fs::remove_file(file)?;
    }
    Ok(())
}

/// Write, verify and publish one snapshot of the database at `database`
/// into `directory`. Returns the path of the published snapshot.
pub(crate) fn create_snapshot(
    database: &Path,
    directory: &Path,
    kind: SnapshotKind,
) -> Result<PathBuf, StorageError> {
    crate::config::ensure_private_dir(directory)?;
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| StorageError::Invalid("system clock is before 1970".to_owned()))?
        .as_millis();
    let name = format!("{}{millis:020}{SNAPSHOT_SUFFIX}", kind.prefix());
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
    fs_guard::sync_directory(directory);
    if let Err(error) = remove_oldest(directory, kind) {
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

/// Take snapshots until shutdown:
///
/// - a daily snapshot at startup when the newest one is older than a day, then
///   once a day;
/// - a configuration snapshot once configuration writes have been quiet for a
///   minute, at most every five minutes.
///
/// Stops when the database is found failed, because a snapshot of a failed
/// database would not be trustworthy.
pub async fn run_backup_schedule(database: Database, mut shutdown: watch::Receiver<bool>) {
    let directory = database.backup_directory().to_path_buf();
    let mut daily_due = match newest_snapshot_age(&directory, SnapshotKind::Daily) {
        Ok(Some(age)) => Instant::now() + DAILY_INTERVAL.saturating_sub(age),
        Ok(None) => Instant::now(),
        Err(error) => {
            tracing::warn!(%error, "could not inspect daily database snapshots");
            Instant::now() + DAILY_INTERVAL
        }
    };
    let mut last_config: Option<Instant> = None;
    let mut poll = tokio::time::interval(CONFIG_POLL);
    loop {
        tokio::select! {
            _ = shutdown.changed() => return,
            _ = poll.tick() => {}
        }
        if !database.is_healthy() {
            tracing::error!("database snapshots stopped because the database failed");
            return;
        }
        if Instant::now() >= daily_due {
            daily_due = Instant::now() + DAILY_INTERVAL;
            log_snapshot(
                database.snapshot(SnapshotKind::Daily).await,
                SnapshotKind::Daily,
            );
            checkpoint_after_snapshot(&database).await;
        }
        let config_allowed = last_config.is_none_or(|at| at.elapsed() >= CONFIG_MIN_INTERVAL);
        if config_allowed && database.configuration_settled(CONFIG_DEBOUNCE) {
            database.clear_configuration_change();
            last_config = Some(Instant::now());
            log_snapshot(
                database.snapshot(SnapshotKind::Config).await,
                SnapshotKind::Config,
            );
            checkpoint_after_snapshot(&database).await;
        }
    }
}

/// After a snapshot, empty the write-ahead log so the main file is a complete
/// copy until the next write. Failure only leaves the log in place.
async fn checkpoint_after_snapshot(database: &Database) {
    if let Err(error) = database.checkpoint().await {
        tracing::debug!(%error, "write-ahead log checkpoint was not completed");
    }
}

fn log_snapshot(result: Result<PathBuf, StorageError>, kind: SnapshotKind) {
    match result {
        Ok(path) => {
            tracing::info!(path = %path.display(), ?kind, "created a verified database snapshot")
        }
        Err(error) => tracing::warn!(%error, ?kind, "could not create a database snapshot"),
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
