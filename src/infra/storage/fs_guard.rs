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
    preflight_database_file(path)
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
