//! Filesystem guard for the SQLite database file.
//!
//! Owns directory creation, path and symlink preflight checks, and the private
//! permissions applied to the database file and its write-ahead sidecars.

use crate::infra::storage::StorageError;
use std::{fs, io, path::Path};

/// Suffixes of the SQLite files that hold database contents while the database
/// is open: the main file, the write-ahead log and the shared-memory index.
const DATABASE_FILE_SUFFIXES: [&str; 3] = ["", "-wal", "-shm"];

/// Create the parent directory privately when it is missing, and reject a
/// database path that is a symlink or a directory. An existing parent is left
/// untouched because it may be a shared directory.
pub(super) fn prepare_database_path(path: &Path) -> Result<(), StorageError> {
    crate::config::ensure_no_reparse_path_components(path)?;
    if let Some(parent) = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        && !parent.exists()
    {
        crate::config::ensure_private_dir(parent)?;
    }
    refuse_network_filesystem(path)?;
    preflight_database_file(path)
}

/// Filesystem magic numbers from `statfs(2)` for network and cluster
/// filesystems. SQLite's WAL locking is not reliable on these.
#[cfg(target_os = "linux")]
const NETWORK_FILESYSTEMS: &[(i64, &str)] = &[
    (0x6969, "NFS"),
    (0x517B, "SMB"),
    (0xFE53_4D42, "SMB2"),
    (0xFF53_4D42, "CIFS"),
    (0x00C3_6400, "Ceph"),
    (0x5346_414F, "AFS"),
];

/// Releases before 0.2.9 kept their data in a `.lmdb` directory beside the
/// database path. This build cannot read it, so creating a database here would
/// silently start ExoRoute without the installation's providers and keys.
pub(super) fn refuse_unimported_store(path: &Path) -> Result<(), StorageError> {
    let previous = path.with_extension("lmdb");
    match fs::symlink_metadata(previous.join("data.mdb")) {
        Ok(_) => Err(StorageError::Invalid(format!(
            "'{}' holds data from an older ExoRoute that was never imported; start ExoRoute 0.2.9 once with this data directory, then upgrade, or move that directory away to start empty",
            previous.display()
        ))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(StorageError::Io(error)),
    }
}

#[cfg(target_os = "linux")]
fn refuse_network_filesystem(path: &Path) -> Result<(), StorageError> {
    use std::os::unix::ffi::OsStrExt;
    let directory = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let c_path = std::ffi::CString::new(directory.as_os_str().as_bytes()).map_err(|_| {
        StorageError::Invalid("database directory path contains a NUL byte".to_owned())
    })?;
    // SAFETY: `c_path` is a valid NUL-terminated string that outlives the call,
    // and `stat` is a zeroed `statfs` buffer that `statfs` fills on success.
    let mut stat: libc::statfs = unsafe { std::mem::zeroed() };
    if unsafe { libc::statfs(c_path.as_ptr(), &mut stat) } != 0 {
        return Err(StorageError::Io(io::Error::last_os_error()));
    }
    let filesystem: i64 = stat.f_type;
    match NETWORK_FILESYSTEMS
        .iter()
        .find(|(magic, _)| *magic == filesystem)
    {
        Some((_, name)) => Err(StorageError::Invalid(format!(
            "database directory '{}' is on a {name} network filesystem; the database must be on a local disk",
            directory.display()
        ))),
        None => Ok(()),
    }
}

#[cfg(windows)]
fn refuse_network_filesystem(path: &Path) -> Result<(), StorageError> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
    const DRIVE_REMOTE: u32 = 4;
    let directory = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let absolute = fs::canonicalize(directory)?;
    let root = windows_drive_root(&absolute.to_string_lossy()).ok_or_else(|| {
        StorageError::Invalid(format!(
            "cannot find the drive root of '{}'",
            directory.display()
        ))
    })?;
    let mut wide: Vec<u16> = std::ffi::OsStr::new(&root).encode_wide().collect();
    wide.push(0);
    // SAFETY: `wide` is a NUL-terminated UTF-16 string that outlives the call.
    let drive_type = unsafe { GetDriveTypeW(wide.as_ptr()) };
    if drive_type == DRIVE_REMOTE {
        return Err(StorageError::Invalid(format!(
            "database directory '{}' is on a network drive; the database must be on a local disk",
            directory.display()
        )));
    }
    Ok(())
}

/// Root to pass to `GetDriveTypeW` for a canonical Windows path: `C:\` for a
/// drive path, `\\server\share\` for a UNC path. Verbatim prefixes added by
/// `canonicalize` are removed first.
#[cfg(any(windows, test))]
pub(super) fn windows_drive_root(canonical: &str) -> Option<String> {
    if let Some(unc) = canonical.strip_prefix(r"\\?\UNC\") {
        let mut parts = unc.split('\\');
        let server = parts.next().filter(|part| !part.is_empty())?;
        let share = parts.next().filter(|part| !part.is_empty())?;
        return Some(format!(r"\\{server}\{share}\"));
    }
    let plain = canonical.strip_prefix(r"\\?\").unwrap_or(canonical);
    if plain.starts_with(r"\\") {
        let mut parts = plain.trim_start_matches('\\').split('\\');
        let server = parts.next().filter(|part| !part.is_empty())?;
        let share = parts.next().filter(|part| !part.is_empty())?;
        return Some(format!(r"\\{server}\{share}\"));
    }
    let mut chars = plain.chars();
    let letter = chars.next().filter(char::is_ascii_alphabetic)?;
    if chars.next()? != ':' {
        return None;
    }
    Some(format!("{letter}:\\"))
}

#[cfg(not(any(target_os = "linux", windows)))]
fn refuse_network_filesystem(_path: &Path) -> Result<(), StorageError> {
    Ok(())
}

pub(super) fn preflight_database_file(path: &Path) -> Result<(), StorageError> {
    for suffix in DATABASE_FILE_SUFFIXES {
        let file = sidecar(path, suffix);
        match fs::symlink_metadata(&file) {
            Ok(metadata) => {
                if metadata.file_type().is_symlink() || !metadata.is_file() {
                    return Err(StorageError::Invalid(format!(
                        "database file '{}' must be a regular file, not a symlink or directory",
                        file.display()
                    )));
                }
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(StorageError::Io(error)),
        }
    }
    Ok(())
}

/// Apply private permissions to the database file and any existing sidecars.
pub(super) fn secure_database_files(path: &Path) -> Result<(), StorageError> {
    for suffix in DATABASE_FILE_SUFFIXES {
        let file = sidecar(path, suffix);
        match fs::symlink_metadata(&file) {
            Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_file() => {
                return Err(StorageError::Invalid(format!(
                    "database file '{}' must be a regular file, not a symlink or directory",
                    file.display()
                )));
            }
            Ok(_) => crate::config::ensure_private_file(&file)?,
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(StorageError::Io(error)),
        }
    }
    Ok(())
}

/// Path of a database sidecar file, e.g. `exoroute.sqlite3-wal`.
pub(super) fn sidecar(path: &Path, suffix: &str) -> std::path::PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    std::path::PathBuf::from(name)
}

/// Suffix of the identity marker beside the database. Its presence means this
/// database file was opened successfully before, so a missing or emptied file
/// is a failure to report, never a reason to start a fresh database.
const IDENTITY_SUFFIX: &str = ".identity";

/// Identity of the main database file as the filesystem reports it. Unix uses
/// the device and inode numbers; other platforms use a constant and rely on
/// the existence and size checks alone.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct FileKey(u64, u64);

pub(super) fn file_key(path: &Path) -> Result<FileKey, StorageError> {
    let metadata = fs::metadata(path)?;
    Ok(key_from_metadata(&metadata))
}

#[cfg(unix)]
fn key_from_metadata(metadata: &fs::Metadata) -> FileKey {
    use std::os::unix::fs::MetadataExt;
    FileKey(metadata.dev(), metadata.ino())
}

#[cfg(not(unix))]
fn key_from_metadata(_metadata: &fs::Metadata) -> FileKey {
    FileKey(0, 0)
}

fn missing_database(path: &Path) -> StorageError {
    StorageError::Corrupt(format!(
        "database file '{}' is missing or empty, but an identity marker shows it held data. Move the remaining database files aside and restore a backup from the 'backups' directory next to it",
        path.display()
    ))
}

/// Refuse to continue when the identity marker exists but the database file is
/// missing or empty. The marker is left in place; removing it is the explicit
/// step that allows a fresh database to be created.
pub(super) fn check_identity_marker(path: &Path) -> Result<(), StorageError> {
    let marker = sidecar(path, IDENTITY_SUFFIX);
    match fs::symlink_metadata(&marker) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_file() => {
            return Err(StorageError::Invalid(format!(
                "identity marker '{}' must be a regular file",
                marker.display()
            )));
        }
        Ok(_) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(StorageError::Io(error)),
    }
    match fs::metadata(path) {
        Ok(metadata) if metadata.len() > 0 => Ok(()),
        Ok(_) => Err(missing_database(path)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Err(missing_database(path)),
        Err(error) => Err(StorageError::Io(error)),
    }
}

/// Write the identity marker once the database holds data. Existing markers are
/// left unchanged.
pub(super) fn ensure_identity_marker(path: &Path) -> Result<(), StorageError> {
    let marker = sidecar(path, IDENTITY_SUFFIX);
    if fs::symlink_metadata(&marker).is_ok() {
        return Ok(());
    }
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&marker)?;
    io::Write::write_all(
        &mut file,
        uuid::Uuid::new_v4().simple().to_string().as_bytes(),
    )?;
    file.sync_all()?;
    drop(file);
    crate::config::ensure_private_file(&marker)?;
    Ok(())
}

/// Check that the database path still names the file this process opened.
/// A replaced, removed or emptied file must not keep accepting writes, because
/// the data the process writes would not be the data on the user's disk.
pub(super) fn verify_file_key(path: &Path, opened: FileKey) -> Result<(), StorageError> {
    match fs::metadata(path) {
        Ok(metadata) if metadata.len() > 0 && key_from_metadata(&metadata) == opened => Ok(()),
        Ok(metadata) if metadata.len() == 0 => Err(StorageError::Corrupt(format!(
            "database file '{}' was emptied while ExoRoute was running",
            path.display()
        ))),
        Ok(_) => Err(StorageError::Corrupt(format!(
            "database file '{}' was replaced while ExoRoute was running",
            path.display()
        ))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            Err(StorageError::Corrupt(format!(
                "database file '{}' was removed while ExoRoute was running",
                path.display()
            )))
        }
        Err(error) => Err(StorageError::Io(error)),
    }
}

/// Flush a directory entry change (rename, create) to disk. Best effort: a
/// directory cannot be opened for syncing on every platform.
#[cfg(unix)]
pub(super) fn sync_directory(directory: &Path) {
    if let Ok(handle) = fs::File::open(directory) {
        let _ = handle.sync_all();
    }
}

#[cfg(not(unix))]
pub(super) fn sync_directory(_directory: &Path) {}
