//! Copy, verify and publish a legacy LMDB store as a SQLite database.
//!
//! The source is only read. Rows are copied table by table into a temporary
//! SQLite file in bounded batches. Each table is then read back and checked
//! against the source by row count and a SHA-256 digest of its keys and
//! logical payloads. Only after every table matches is the temporary file
//! renamed into place, so a crash or mismatch never leaves a partial database
//! at the final path.

use super::reader::{LegacyStore, is_internal_meta_key};
use crate::infra::storage::{StorageError, Table, codec, database, dictionary, fs_guard, sql};
use rusqlite::{Connection, OpenFlags, TransactionBehavior};
use sha2::{Digest, Sha256};
use std::{fs, path::Path};

/// Rows per write transaction during the copy. Bounds both the number of rows
/// and the bytes held in memory before a batch commits.
const BATCH_ROWS: usize = 512;
const BATCH_BYTES: usize = 8 * 1024 * 1024;
const TEMPORARY_SUFFIX: &str = ".importing";

pub(super) struct ImportReport {
    pub tables: usize,
    pub rows: u64,
}

struct TableDigest {
    table: Table,
    rows: u64,
    digest: [u8; 32],
}

pub(super) fn import_into(source: &Path, target: &Path) -> Result<ImportReport, StorageError> {
    // A write-ahead log left by an earlier database would be applied to the
    // imported file on its next open, so it must be moved aside first.
    for suffix in ["-wal", "-shm"] {
        if fs::symlink_metadata(fs_guard::sidecar(target, suffix)).is_ok() {
            return Err(StorageError::Invalid(format!(
                "a leftover '{suffix}' file sits beside the database path; move it aside before importing"
            )));
        }
    }
    let temporary = fs_guard::sidecar(target, TEMPORARY_SUFFIX);
    remove_stale_temporary(&temporary)?;
    let report = match copy_and_verify(source, &temporary) {
        Ok(report) => report,
        Err(error) => {
            discard_temporary(&temporary);
            return Err(error);
        }
    };
    if let Err(error) = publish(&temporary, target) {
        discard_temporary(&temporary);
        return Err(error);
    }
    Ok(report)
}

fn publish(temporary: &Path, target: &Path) -> Result<(), StorageError> {
    fs_guard::secure_database_files(temporary)?;
    fs::rename(temporary, target)?;
    sync_parent(target);
    Ok(())
}

fn discard_temporary(temporary: &Path) {
    if let Err(error) = remove_stale_temporary(temporary) {
        tracing::warn!(%error, "could not remove the unpublished legacy import file");
    }
}

fn copy_and_verify(source: &Path, temporary: &Path) -> Result<ImportReport, StorageError> {
    let store = LegacyStore::open(source)?;
    let read = store.read_txn()?;
    let meta = store.table(&read, Table::Meta)?;
    let stored_version = match meta.as_ref() {
        Some(meta) => meta
            .get(&read, "storage_format_version")
            .map_err(super::reader::legacy_error)?,
        None => None,
    };
    let version = stored_version
        .map(codec::decode_record::<u32>)
        .transpose()?;
    match version {
        Some(version) if crate::infra::storage::is_readable_storage_version(version) => {}
        Some(version) => {
            return Err(StorageError::Invalid(format!(
                "legacy LMDB storage format {version} cannot be imported by this build"
            )));
        }
        None => {
            return Err(StorageError::Invalid(
                "legacy LMDB store has no storage format version".to_owned(),
            ));
        }
    }
    let dictionary = read_legacy_dictionary(&read, meta.as_ref())?;

    let mut connection = database::open_connection(
        temporary,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
    )?;
    database::configure_writer(&connection)?;
    sql::create_schema(&connection)?;

    let mut digests = Vec::new();
    for &table in Table::ALL {
        let Some(database) = store.table(&read, table)? else {
            continue;
        };
        let digest = copy_table(
            &store,
            &read,
            &database,
            table,
            dictionary.as_deref(),
            &mut connection,
        )?;
        digests.push(digest);
    }
    drop(read);
    for expected in &digests {
        verify_table(&connection, expected)?;
    }
    let rows = digests.iter().map(|digest| digest.rows).sum();
    let tables = digests.len();
    checkpoint_and_close(connection)?;
    Ok(ImportReport { tables, rows })
}

fn copy_table(
    store: &LegacyStore,
    read: &heed::RoTxn<'_, heed::WithoutTls>,
    database: &heed::Database<heed::types::Str, heed::types::Bytes>,
    table: Table,
    dictionary: Option<&[u8]>,
    connection: &mut Connection,
) -> Result<TableDigest, StorageError> {
    let mut hasher = Sha256::new();
    let mut rows = 0u64;
    let mut batch: Vec<(String, Vec<u8>)> = Vec::new();
    let mut batch_bytes = 0usize;
    for item in database.iter(read).map_err(super::reader::legacy_error)? {
        let (key, stored) = item.map_err(super::reader::legacy_error)?;
        if table == Table::Meta && (key == "storage_format_version" || is_internal_meta_key(key)) {
            continue;
        }
        let raw = store.logical_value(table, key, stored, dictionary)?;
        digest_row(&mut hasher, key, &raw);
        rows += 1;
        batch_bytes = batch_bytes.saturating_add(key.len() + raw.len());
        batch.push((key.to_owned(), raw));
        if batch.len() >= BATCH_ROWS || batch_bytes >= BATCH_BYTES {
            write_batch(connection, table, &batch)?;
            batch.clear();
            batch_bytes = 0;
        }
    }
    write_batch(connection, table, &batch)?;
    tracing::info!(table = table.name(), rows, "imported legacy table");
    Ok(TableDigest {
        table,
        rows,
        digest: hasher.finalize().into(),
    })
}

/// Read the stored request-log dictionary from the legacy store, bounded in
/// size, so frames written with it can be decoded during the copy.
fn read_legacy_dictionary(
    read: &heed::RoTxn<'_, heed::WithoutTls>,
    meta: Option<&heed::Database<heed::types::Str, heed::types::Bytes>>,
) -> Result<Option<Vec<u8>>, StorageError> {
    let Some(meta) = meta else {
        return Ok(None);
    };
    let Some(stored) = meta
        .get(read, dictionary::REQUEST_LOG_DICTIONARY_KEY)
        .map_err(super::reader::legacy_error)?
    else {
        return Ok(None);
    };
    let dictionary: Vec<u8> = codec::decode_record(stored)?;
    if dictionary.len() > dictionary::REQUEST_LOG_DICTIONARY_MAX_BYTES {
        return Err(StorageError::Invalid(
            "legacy request-log dictionary exceeds its size bound".to_owned(),
        ));
    }
    Ok(Some(dictionary))
}

fn write_batch(
    connection: &mut Connection,
    table: Table,
    batch: &[(String, Vec<u8>)],
) -> Result<(), StorageError> {
    if batch.is_empty() {
        return Ok(());
    }
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    for (key, raw) in batch {
        let (encoding, stored) = codec::encode_plain(raw)?;
        sql::upsert(&transaction, table, key, encoding, &stored)?;
    }
    transaction.commit()?;
    Ok(())
}

fn verify_table(connection: &Connection, expected: &TableDigest) -> Result<(), StorageError> {
    let transaction = connection.unchecked_transaction()?;
    let mut hasher = Sha256::new();
    let mut rows = 0u64;
    sql::visit_rows(
        &transaction,
        expected.table,
        "",
        None,
        false,
        i64::MAX as usize,
        |key, encoding, bytes| {
            let raw = codec::decode_stored(encoding, bytes)?;
            digest_row(&mut hasher, key, &raw);
            rows += 1;
            Ok(true)
        },
    )?;
    let digest: [u8; 32] = hasher.finalize().into();
    if rows != expected.rows || digest != expected.digest {
        return Err(StorageError::Invalid(format!(
            "legacy import verification failed for table '{}'",
            expected.table.name()
        )));
    }
    Ok(())
}

/// Length-prefixed key and payload, so distinct row sequences cannot collide
/// by concatenation.
fn digest_row(hasher: &mut Sha256, key: &str, raw: &[u8]) {
    hasher.update((key.len() as u64).to_le_bytes());
    hasher.update(key.as_bytes());
    hasher.update((raw.len() as u64).to_le_bytes());
    hasher.update(raw);
}

fn checkpoint_and_close(connection: Connection) -> Result<(), StorageError> {
    connection.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?;
    connection
        .close()
        .map_err(|(_, error)| StorageError::from(error))
}

fn remove_stale_temporary(temporary: &Path) -> Result<(), StorageError> {
    for suffix in ["", "-wal", "-shm"] {
        let file = fs_guard::sidecar(temporary, suffix);
        match fs::remove_file(&file) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(StorageError::Io(error)),
        }
    }
    Ok(())
}

#[cfg(unix)]
fn sync_parent(target: &Path) {
    if let Some(parent) = target
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        && let Ok(directory) = fs::File::open(parent)
    {
        let _ = directory.sync_all();
    }
}

#[cfg(not(unix))]
fn sync_parent(_target: &Path) {}
