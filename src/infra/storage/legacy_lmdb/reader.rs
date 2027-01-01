//! Read-only access to a legacy LMDB store.
//!
//! The environment is opened with `MDB_RDONLY`, so LMDB never writes to it and
//! never reclaims reader slots. Request-log payloads that the old engine moved
//! into pack files are dereferenced here, and the old compact index encoding
//! is expanded back to the logical value.

use crate::infra::storage::{StorageError, Table, codec};
use heed::{
    Database as HeedDatabase, Env, EnvFlags, EnvOpenOptions, RoTxn, WithoutTls,
    types::{Bytes, Str},
};
use std::{
    borrow::Cow,
    cell::RefCell,
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
};
use uuid::Uuid;

const DATA_FILE: &str = "data.mdb";
const PACK_DIRECTORY: &str = "request-packs";
const MAP_SIZE_MARKER_PREFIX: &str = ".exoroute-map-size-";
const INITIAL_MAP_SIZE: usize = 1024 * 1024 * 1024;
const MAX_MAP_SIZE: usize = 1 << 40;
const PAGE_BYTES: usize = 4096;
const MAX_READERS: u32 = 256;
const MAX_NAMED_DATABASES: u32 = 64;

/// Key prefixes and names the old engine stored in its metadata table for
/// pack bookkeeping. They are internal to that engine and never imported.
const PACK_ACTIVE_KEY: &str = "request_pack_active";
const PACK_MIGRATED_KEY: &str = "request_pack_migrated";
const PACK_COMPACT_KEY: &str = "request_pack_compact_pending";
const PACK_REF_PREFIX: &str = "request_pack_refs/";

const POINTER_MAGIC: [u8; 4] = [0xfe, b'P', b'K', 1];
const POINTER_BYTES: usize = 32;
const TARGET_PACK_BYTES: u64 = 8 * 1024 * 1024;

pub(in crate::infra::storage) fn is_internal_meta_key(key: &str) -> bool {
    key == PACK_ACTIVE_KEY
        || key == PACK_MIGRATED_KEY
        || key == PACK_COMPACT_KEY
        || key.starts_with(PACK_REF_PREFIX)
}

pub(super) struct LegacyStore {
    env: Env<WithoutTls>,
    directory: PathBuf,
    open_pack: RefCell<Option<(Uuid, File)>>,
}

impl LegacyStore {
    pub(super) fn open(directory: &Path) -> Result<Self, StorageError> {
        crate::config::ensure_no_reparse_path_components(directory)?;
        let data = directory.join(DATA_FILE);
        let metadata = fs::symlink_metadata(&data).map_err(|error| {
            StorageError::Invalid(format!(
                "legacy LMDB store has no readable data file: {error}"
            ))
        })?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err(StorageError::Invalid(
                "legacy LMDB data file is not a regular file".to_owned(),
            ));
        }
        let map_size = legacy_map_size(directory, metadata.len())?;
        let mut options = EnvOpenOptions::new().read_txn_without_tls();
        options
            .map_size(map_size)
            .max_readers(MAX_READERS)
            .max_dbs(MAX_NAMED_DATABASES);
        // SAFETY: `MDB_RDONLY` is LMDB's documented read-only open. The path is
        // a real directory checked above, and the import holds no write
        // transaction, so LMDB never writes or reclaims the source.
        unsafe {
            options.flags(EnvFlags::READ_ONLY);
        }
        // SAFETY: the directory is a validated legacy LMDB environment opened
        // read-only; no other code in this process maps or writes it.
        let env = unsafe { options.open(directory) }.map_err(|error| {
            StorageError::Backend(format!(
                "could not open legacy LMDB store read-only: {error}"
            ))
        })?;
        Ok(Self {
            env,
            directory: directory.to_path_buf(),
            open_pack: RefCell::new(None),
        })
    }

    pub(super) fn read_txn(&self) -> Result<RoTxn<'_, WithoutTls>, StorageError> {
        self.env.read_txn().map_err(legacy_error)
    }

    /// Open one named table for reading. A table absent from an older store
    /// yields `None` and is treated as empty.
    pub(super) fn table(
        &self,
        transaction: &RoTxn<'_, WithoutTls>,
        table: Table,
    ) -> Result<Option<HeedDatabase<Str, Bytes>>, StorageError> {
        self.env
            .open_database::<Str, Bytes>(transaction, Some(table.name()))
            .map_err(legacy_error)
    }

    /// Convert one stored legacy value to the logical raw bincode payload used
    /// by the SQLite engine.
    pub(super) fn logical_value(
        &self,
        table: Table,
        key: &str,
        stored: &[u8],
        dictionary: Option<&[u8]>,
    ) -> Result<Vec<u8>, StorageError> {
        if table == Table::RequestLogIndex && stored.is_empty() {
            let id = index_id(key).ok_or_else(|| {
                StorageError::Invalid("compact legacy index key has no log identifier".to_owned())
            })?;
            return codec::encode_record(&id);
        }
        let payload = self.payload(table, stored)?;
        if table == Table::RequestLogs {
            return codec::decode_snapshot_payload(&payload, dictionary).map(Cow::into_owned);
        }
        Ok(payload.into_owned())
    }

    fn payload<'b>(&self, table: Table, bytes: &'b [u8]) -> Result<Cow<'b, [u8]>, StorageError> {
        if table != Table::RequestLogs {
            return Ok(Cow::Borrowed(bytes));
        }
        let Some(pointer) = Pointer::decode(bytes)? else {
            return Ok(Cow::Borrowed(bytes));
        };
        let mut slot = self.open_pack.borrow_mut();
        if slot.as_ref().is_none_or(|(id, _)| *id != pointer.id) {
            let path = self
                .directory
                .join(PACK_DIRECTORY)
                .join(format!("{}.pack", pointer.id.simple()));
            *slot = Some((pointer.id, open_pack_file(&path)?));
        }
        let (_, file) = slot.as_mut().ok_or_else(invalid_pointer)?;
        file.seek(SeekFrom::Start(pointer.offset))?;
        let mut payload = vec![0; pointer.length as usize];
        file.read_exact(&mut payload)?;
        Ok(Cow::Owned(payload))
    }
}

/// Map size used to open the legacy store. The largest recorded marker wins,
/// and the data file length is always covered so LMDB never refuses the open.
fn legacy_map_size(directory: &Path, data_bytes: u64) -> Result<usize, StorageError> {
    let mut map_size = INITIAL_MAP_SIZE;
    let mut candidate = INITIAL_MAP_SIZE;
    loop {
        let marker = directory.join(format!("{MAP_SIZE_MARKER_PREFIX}{candidate}"));
        match fs::symlink_metadata(&marker) {
            Ok(metadata) => {
                if metadata.file_type().is_symlink() || !metadata.is_file() || metadata.len() != 0 {
                    return Err(StorageError::Invalid(
                        "legacy LMDB map-size marker must be an empty regular file".to_owned(),
                    ));
                }
                map_size = map_size.max(candidate);
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(StorageError::Io(error)),
        }
        let next = candidate.saturating_mul(2).min(MAX_MAP_SIZE);
        if next <= candidate {
            break;
        }
        candidate = next;
    }
    let data_pages = usize::try_from(data_bytes)
        .unwrap_or(usize::MAX)
        .div_ceil(PAGE_BYTES)
        .saturating_mul(PAGE_BYTES);
    let size = map_size.max(data_pages);
    if size > MAX_MAP_SIZE {
        return Err(StorageError::Invalid(
            "legacy LMDB store is larger than the supported map size".to_owned(),
        ));
    }
    Ok(size)
}

/// Dereferences a request-log pointer: magic, pack id, offset and length.
struct Pointer {
    id: Uuid,
    offset: u64,
    length: u32,
}

impl Pointer {
    fn decode(bytes: &[u8]) -> Result<Option<Self>, StorageError> {
        if !bytes.starts_with(&POINTER_MAGIC) {
            return Ok(None);
        }
        if bytes.len() != POINTER_BYTES {
            return Err(invalid_pointer());
        }
        let [_, _, _, _, id @ .., a, b, c, d, e, f, g, h, i, j, k, l] = bytes else {
            return Err(invalid_pointer());
        };
        let id = Uuid::from_slice(id).map_err(|_| invalid_pointer())?;
        let offset = u64::from_le_bytes([*a, *b, *c, *d, *e, *f, *g, *h]);
        let length = u32::from_le_bytes([*i, *j, *k, *l]);
        if length == 0
            || length as usize > crate::infra::storage::MAX_SNAPSHOT_RECORD_BYTES
            || offset > TARGET_PACK_BYTES
        {
            return Err(invalid_pointer());
        }
        Ok(Some(Self { id, offset, length }))
    }
}

fn invalid_pointer() -> StorageError {
    StorageError::Invalid("invalid legacy request pack reference".to_owned())
}

fn open_pack_file(path: &Path) -> Result<File, StorageError> {
    crate::config::ensure_no_reparse_path_components(path)?;
    if !fs::symlink_metadata(path)?.is_file() {
        return Err(StorageError::Invalid(
            "legacy request pack is not a regular file".to_owned(),
        ));
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(path)?;
    if !file.metadata()?.is_file() {
        return Err(StorageError::Invalid(
            "legacy request pack is not a regular file".to_owned(),
        ));
    }
    Ok(file)
}

/// The old compact index stored an empty value and derived the log identifier
/// from the key's final segment.
fn index_id(key: &str) -> Option<&str> {
    key.rsplit_once('/')
        .map(|(_, id)| id)
        .filter(|id| !id.is_empty())
}

pub(super) fn legacy_error(error: heed::Error) -> StorageError {
    StorageError::Backend(format!("legacy LMDB store error: {error}"))
}
