//! Append-only packs for request log payloads. LMDB owns every committed
//! reference. A writer syncs its packs before committing the corresponding
//! LMDB transaction, and maintenance only reaps packs outside all transactions.

use super::{MAX_SNAPSHOT_RECORD_BYTES, StorageError, Table, codec};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::{
    borrow::Cow,
    cell::RefCell,
    fs::{self, File, OpenOptions, ReadDir},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};
use uuid::Uuid;

pub(super) const COMPACT_KEY: &str = "request_pack_compact_pending";
pub(super) const MIGRATED_KEY: &str = "request_pack_migrated";
pub(super) const ACTIVE_KEY: &str = "request_pack_active";
pub(super) const REF_PREFIX: &str = "request_pack_refs/";
const MAGIC: [u8; 4] = [0xfe, b'P', b'K', 1];
const POINTER_BYTES: usize = 32;
const TARGET_PACK_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Clone, Copy, Serialize, Deserialize)]
pub(super) struct ActivePack {
    pub id: [u8; 16],
    pub length: u64,
}

pub(super) struct Pointer {
    pub id: Uuid,
    offset: u64,
    length: u32,
}

impl Pointer {
    pub fn decode(bytes: &[u8]) -> Result<Option<Self>, StorageError> {
        if !bytes.starts_with(&MAGIC) {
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
        if length == 0 || length as usize > MAX_SNAPSHOT_RECORD_BYTES || offset > TARGET_PACK_BYTES
        {
            return Err(invalid_pointer());
        }
        Ok(Some(Self { id, offset, length }))
    }

    pub fn encode(&self) -> [u8; POINTER_BYTES] {
        let mut bytes = [0; POINTER_BYTES];
        bytes[..4].copy_from_slice(&MAGIC);
        bytes[4..20].copy_from_slice(self.id.as_bytes());
        bytes[20..28].copy_from_slice(&self.offset.to_le_bytes());
        bytes[28..32].copy_from_slice(&self.length.to_le_bytes());
        bytes
    }
}

fn invalid_pointer() -> StorageError {
    StorageError::Invalid("invalid request pack reference".to_owned())
}

pub(super) fn count_key(id: Uuid) -> String {
    format!("{REF_PREFIX}{}", id.simple())
}

pub(super) fn internal_key(key: &str) -> bool {
    key == ACTIVE_KEY || key == MIGRATED_KEY || key == COMPACT_KEY || key.starts_with(REF_PREFIX)
}

fn index_id(key: &str) -> Option<&str> {
    key.rsplit_once('/')
        .map(|(_, id)| id)
        .filter(|id| !id.is_empty())
}

pub(super) fn compact_index_value(key: &str, value: &[u8]) -> bool {
    let Some(id) = index_id(key) else {
        return false;
    };
    let length = (id.len() as u64).to_le_bytes();
    value.starts_with(&length) && value.get(length.len()..) == Some(id.as_bytes())
}

fn compact_index_id<'a>(
    table: Table,
    key: &'a str,
    value: &[u8],
) -> Result<Option<&'a str>, StorageError> {
    if table != Table::RequestLogIndex || !value.is_empty() {
        return Ok(None);
    }
    index_id(key).map(Some).ok_or_else(|| {
        StorageError::Invalid("compact request index key has no log identifier".to_owned())
    })
}

fn pack_path(directory: &Path, id: Uuid) -> PathBuf {
    directory.join(format!("{}.pack", id.simple()))
}

fn open_pack(path: &Path, write: bool, create: bool) -> Result<File, StorageError> {
    crate::config::ensure_no_reparse_path_components(path)?;
    if !create && !fs::symlink_metadata(path)?.is_file() {
        return Err(StorageError::Invalid(
            "request pack is not a regular file".to_owned(),
        ));
    }
    let mut options = OpenOptions::new();
    options.read(true).write(write).create_new(create);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options
            .mode(0o600)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(path)?;
    if !file.metadata()?.is_file() {
        return Err(StorageError::Invalid(
            "request pack is not a regular file".to_owned(),
        ));
    }
    if create {
        crate::config::ensure_private_file(path)?;
    }
    Ok(file)
}

pub(super) struct PackReader<'a> {
    directory: &'a Path,
    file: RefCell<Option<(Uuid, File)>>,
}

impl<'a> PackReader<'a> {
    pub fn new(directory: &'a Path) -> Self {
        Self {
            directory,
            file: RefCell::new(None),
        }
    }

    pub fn decode<T: DeserializeOwned>(
        &self,
        table: Table,
        key: &str,
        value: &[u8],
    ) -> Result<T, StorageError> {
        if let Some(id) = compact_index_id(table, key, value)? {
            return T::deserialize(
                serde::de::value::StrDeserializer::<serde::de::value::Error>::new(id),
            )
            .map_err(|error| StorageError::Codec(error.to_string()));
        }
        codec::decode_stored_record(table, &self.payload(table, value)?)
    }

    pub fn snapshot_payload<'b>(
        &self,
        table: Table,
        key: &str,
        value: &'b [u8],
    ) -> Result<Cow<'b, [u8]>, StorageError> {
        if let Some(id) = compact_index_id(table, key, value)? {
            return codec::encode_record(&id).map(Cow::Owned);
        }
        self.payload(table, value)
    }

    pub fn payload<'b>(
        &self,
        table: Table,
        bytes: &'b [u8],
    ) -> Result<Cow<'b, [u8]>, StorageError> {
        if table != Table::RequestLogs {
            return Ok(Cow::Borrowed(bytes));
        }
        let Some(pointer) = Pointer::decode(bytes)? else {
            return Ok(Cow::Borrowed(bytes));
        };
        let mut slot = self.file.borrow_mut();
        if slot.as_ref().is_none_or(|(id, _)| *id != pointer.id) {
            let path = pack_path(self.directory, pointer.id);
            *slot = Some((pointer.id, open_pack(&path, false, false)?));
        }
        let (_, file) = slot.as_mut().ok_or_else(invalid_pointer)?;
        file.seek(SeekFrom::Start(pointer.offset))?;
        let mut payload = vec![0; pointer.length as usize];
        file.read_exact(&mut payload)?;
        Ok(Cow::Owned(payload))
    }
}

pub(super) struct PackWriter<'a> {
    directory: &'a Path,
    open: Option<(Uuid, File)>,
    created: bool,
}

impl<'a> PackWriter<'a> {
    pub fn new(directory: &'a Path) -> Self {
        Self {
            directory,
            open: None,
            created: false,
        }
    }

    pub fn append(
        &mut self,
        active: Option<ActivePack>,
        payload: &[u8],
    ) -> Result<(ActivePack, Pointer), StorageError> {
        let length = u32::try_from(payload.len()).map_err(|_| invalid_pointer())?;
        if length == 0 || payload.len() > MAX_SNAPSHOT_RECORD_BYTES {
            return Err(invalid_pointer());
        }
        let fits = active
            .filter(|pack| pack.length.saturating_add(u64::from(length)) <= TARGET_PACK_BYTES);
        let (state, create) = match fits {
            Some(pack) => (pack, false),
            None => (
                ActivePack {
                    id: *Uuid::new_v4().as_bytes(),
                    length: 0,
                },
                true,
            ),
        };
        let id = Uuid::from_bytes(state.id);
        if self.open.as_ref().is_none_or(|(open, _)| *open != id) {
            self.sync_file()?;
            let path = pack_path(self.directory, id);
            let mut file = open_pack(&path, true, create)?;
            let physical_length = file.metadata()?.len();
            if physical_length < state.length {
                return Err(invalid_pointer());
            }
            if physical_length > state.length {
                // A failed transaction may leave a suffix. Committed readers
                // only hold references ending at or before this offset.
                file.set_len(state.length)?;
            }
            file.seek(SeekFrom::Start(state.length))?;
            self.open = Some((id, file));
            self.created |= create;
        }
        let (_, file) = self.open.as_mut().ok_or_else(invalid_pointer)?;
        let pointer = Pointer {
            id,
            offset: state.length,
            length,
        };
        file.write_all(payload)?;
        Ok((
            ActivePack {
                length: state.length + u64::from(length),
                ..state
            },
            pointer,
        ))
    }

    fn sync_file(&mut self) -> Result<(), StorageError> {
        if let Some((_, file)) = self.open.take() {
            file.sync_all()?;
        }
        Ok(())
    }

    pub fn finish(&mut self) -> Result<(), StorageError> {
        self.sync_file()?;
        #[cfg(unix)]
        if self.created {
            File::open(self.directory)?.sync_all()?;
        }
        Ok(())
    }
}

pub(super) fn reap_batch(
    directory: &Path,
    cursor: &mut Option<ReadDir>,
    mut in_use: impl FnMut(Uuid) -> Result<bool, StorageError>,
) -> Result<(), StorageError> {
    let entries = if let Some(entries) = cursor.as_mut() {
        entries
    } else {
        cursor.insert(fs::read_dir(directory)?)
    };
    for _ in 0..128 {
        let Some(entry) = entries.next() else {
            *cursor = None;
            break;
        };
        let entry = entry?;
        let name = entry.file_name();
        let Some(id) = name
            .to_str()
            .and_then(|name| name.strip_suffix(".pack"))
            .and_then(|stem| Uuid::parse_str(stem).ok())
        else {
            continue;
        };
        if entry.file_type()?.is_file() && !in_use(id)? {
            fs::remove_file(entry.path())?;
        }
    }
    Ok(())
}
