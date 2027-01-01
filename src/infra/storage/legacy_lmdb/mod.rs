//! One-time import of a legacy LMDB store into the SQLite database.
//!
//! The legacy directory sits beside the SQLite file with a `.lmdb` extension.
//! It is imported only when the SQLite file does not exist yet, and it is never
//! written or removed. The LMDB reader and request-pack pointers exist only for
//! this import; they are removed together with the `heed` dependency in the
//! release that drops LMDB support.

mod import;
mod reader;

pub(super) use reader::is_internal_meta_key;

use crate::infra::storage::StorageError;
use std::{fs, io, path::Path};

pub(super) fn import_if_present(target: &Path) -> Result<(), StorageError> {
    let source = target.with_extension("lmdb");
    match fs::symlink_metadata(&source) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => Err(
            StorageError::Invalid("legacy LMDB path must be a real directory".to_owned()),
        ),
        Ok(_) => {
            let report = import::import_into(&source, target)?;
            tracing::info!(
                tables = report.tables,
                rows = report.rows,
                "imported the legacy LMDB store into SQLite"
            );
            Ok(())
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(StorageError::Io(error)),
    }
}
