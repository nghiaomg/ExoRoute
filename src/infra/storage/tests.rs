//! Storage engine tests: transactions, scans, encoding, snapshots, version gate,
//! filesystem guards, and the one-time import of a legacy LMDB store.

use super::*;
use crate::infra::storage::codec;
use crate::infra::storage::{Field, Record, Table};
use std::{fs, path::PathBuf, time::Duration};

fn test_root(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "exoroute-storage-{label}-{}",
        uuid::Uuid::new_v4().simple()
    ))
}

fn database_path(root: &std::path::Path) -> PathBuf {
    root.join("exoroute.sqlite3")
}

/// Read the stored encoding tag of one row straight from the database file.
/// Tests use this to prove which compression form was written.
fn stored_encoding(path: &std::path::Path, table: Table, key: &str) -> Option<i64> {
    let connection =
        rusqlite::Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .expect("open database file read-only");
    let sql = format!("SELECT encoding FROM {} WHERE key = ?1", table.name());
    connection.query_row(&sql, [key], |row| row.get(0)).ok()
}

fn large_record(label: &str) -> Record {
    Record::new()
        .with("id", Field::Text(label.to_owned()))
        .with("payload", Field::Text("provider-config-line\n".repeat(200)))
}

#[tokio::test]
async fn aborted_write_is_invisible_and_reopen_keeps_committed_data() {
    let root = test_root("abort");
    let path = database_path(&root);
    let database = Database::open(&path).await.expect("open database");
    database
        .write(|transaction| transaction.put(Table::Providers, "kept", &Record::new()))
        .await
        .expect("commit kept record");
    let rejected: Result<(), StorageError> = database
        .write(|transaction| {
            transaction.put(Table::Providers, "aborted", &Record::new())?;
            Err(StorageError::Invalid("abort test transaction".to_owned()))
        })
        .await;
    assert!(matches!(rejected, Err(StorageError::Invalid(_))));
    let aborted = database
        .read(|transaction| transaction.get::<Record>(Table::Providers, "aborted"))
        .await
        .expect("read aborted key");
    assert!(aborted.is_none());
    drop(database);

    let reopened = Database::open(&path).await.expect("reopen database");
    let kept = reopened
        .read(|transaction| transaction.get::<Record>(Table::Providers, "kept"))
        .await
        .expect("read committed key");
    assert!(kept.is_some());
    let version = reopened
        .read(|transaction| transaction.get::<u32>(Table::Meta, "storage_format_version"))
        .await
        .expect("read storage version");
    assert_eq!(version, Some(STORAGE_FORMAT_VERSION));
    drop(reopened);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn reverse_prefix_scan_returns_newest_entries_and_resumes_after_cursor() {
    let root = test_root("reverse-prefix-scan");
    let database = Database::open(&database_path(&root))
        .await
        .expect("open database");
    let entries = [
        ("request_log_by_time/2026-09-15 07:08:00/log-1", "log-1"),
        ("request_log_by_time/2026-09-15 07:09:00/log-2", "log-2"),
        ("request_log_by_time/2026-09-15 07:10:00/log-3", "log-3"),
    ];
    database
        .write(move |transaction| {
            for (key, value) in entries {
                transaction.put(Table::RequestLogIndex, key, &value)?;
            }
            Ok(())
        })
        .await
        .expect("seed time index");

    let first_page = database
        .read(|transaction| {
            transaction.scan_prefix_reverse_after::<String>(
                Table::RequestLogIndex,
                "request_log_by_time/",
                None,
                2,
            )
        })
        .await
        .expect("read newest entries");
    assert_eq!(
        first_page
            .iter()
            .map(|(_, value)| value.as_str())
            .collect::<Vec<_>>(),
        ["log-3", "log-2"]
    );

    let cursor = first_page.last().map(|(key, _)| key.clone());
    let second_page = database
        .read(move |transaction| {
            transaction.scan_prefix_reverse_after::<String>(
                Table::RequestLogIndex,
                "request_log_by_time/",
                cursor.as_deref(),
                2,
            )
        })
        .await
        .expect("resume newest-entry scan");
    assert_eq!(
        second_page
            .iter()
            .map(|(_, value)| value.as_str())
            .collect::<Vec<_>>(),
        ["log-1"]
    );

    drop(database);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn reverse_range_accept_leaves_rejected_rows_undecoded() {
    let root = test_root("reverse-range-accept");
    let database = Database::open(&database_path(&root))
        .await
        .expect("open database");
    database
        .write(|transaction| {
            // A `u64` of 7 decodes as a `String` only if seven payload bytes follow it.
            transaction.put(Table::Routes, "range/a-skipped", &7_u64)?;
            transaction.put(Table::Routes, "range/b-kept", &"kept".to_owned())
        })
        .await
        .expect("seed rows");
    let unfiltered = database
        .read(|transaction| {
            transaction.for_each_reverse_range::<String, _>(
                Table::Routes,
                "range/",
                "range0",
                10,
                |_, _| Ok(()),
            )
        })
        .await;
    assert!(
        unfiltered.is_err(),
        "the skipped row must fail to decode as a String"
    );
    let kept = database
        .read(|transaction| {
            let mut kept = Vec::new();
            transaction.for_each_reverse_range_where::<String, _, _>(
                Table::Routes,
                "range/",
                "range0",
                10,
                |key| Ok(key.ends_with("kept")),
                |key, value| {
                    kept.push((key.to_owned(), value));
                    Ok(())
                },
            )?;
            Ok::<_, StorageError>(kept)
        })
        .await
        .expect("reverse range with an accept filter");
    assert_eq!(kept, vec![("range/b-kept".to_owned(), "kept".to_owned())]);
    drop(database);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn unbounded_scan_limit_is_accepted_and_reads_every_row() {
    let root = test_root("unbounded-limit");
    let database = Database::open(&database_path(&root))
        .await
        .expect("open database");
    database
        .write(|transaction| {
            for key in ["scan/a", "scan/b", "scan/c"] {
                transaction.put(Table::Routes, key, &1_i64)?;
            }
            Ok(())
        })
        .await
        .expect("seed keys");
    let forward = database
        .read(|transaction| transaction.scan_prefix::<i64>(Table::Routes, "scan/", usize::MAX))
        .await
        .expect("forward scan with no limit");
    assert_eq!(forward.len(), 3);
    let reverse = database
        .read(|transaction| {
            transaction.scan_prefix_reverse_after::<i64>(Table::Routes, "scan/", None, usize::MAX)
        })
        .await
        .expect("reverse scan with no limit");
    assert_eq!(reverse.len(), 3);
    drop(database);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn prefix_scan_stops_at_the_prefix_boundary_and_respects_the_limit() {
    let root = test_root("prefix-boundary");
    let database = Database::open(&database_path(&root))
        .await
        .expect("open database");
    database
        .write(|transaction| {
            for key in ["route/a", "route/b", "route0", "routes/x", "other"] {
                transaction.put(Table::Routes, key, &key.to_owned())?;
            }
            Ok(())
        })
        .await
        .expect("seed keys");
    let values = database
        .read(|transaction| transaction.scan_prefix::<String>(Table::Routes, "route/", 10))
        .await
        .expect("scan prefix");
    assert_eq!(
        values
            .iter()
            .map(|(key, _)| key.as_str())
            .collect::<Vec<_>>(),
        ["route/a", "route/b"]
    );
    let limited = database
        .read(|transaction| transaction.scan_prefix::<String>(Table::Routes, "", 1))
        .await
        .expect("limited scan");
    assert_eq!(limited.len(), 1);
    drop(database);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn concurrent_writers_commit_every_record_exactly_once() {
    let root = test_root("writers");
    let database = Database::open(&database_path(&root))
        .await
        .expect("open database");
    let mut tasks = Vec::new();
    for writer in 0_i64..8 {
        let database = database.clone();
        tasks.push(tokio::spawn(async move {
            for index in 0_i64..50 {
                let key = format!("writer-{writer}/{index}");
                let value: i64 = writer * 1000 + index;
                database
                    .write(move |transaction| transaction.put(Table::Routes, &key, &value))
                    .await
                    .expect("commit record");
            }
        }));
    }
    for task in tasks {
        task.await.expect("writer task");
    }
    let count = database
        .read(|transaction| transaction.scan_prefix::<i64>(Table::Routes, "writer-", 1000))
        .await
        .expect("count records")
        .len();
    assert_eq!(count, 400);
    drop(database);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn put_if_absent_refuses_to_overwrite_an_existing_row() {
    let root = test_root("put-if-absent");
    let database = Database::open(&database_path(&root))
        .await
        .expect("open database");
    database
        .write(|transaction| transaction.put_if_absent(Table::Routes, "once", &1_i64))
        .await
        .expect("first insert");
    let second = database
        .write(|transaction| transaction.put_if_absent(Table::Routes, "once", &2_i64))
        .await;
    assert!(matches!(second, Err(StorageError::Conflict)));
    let stored = database
        .read(|transaction| transaction.get::<i64>(Table::Routes, "once"))
        .await
        .expect("read value");
    assert_eq!(stored, Some(1));
    drop(database);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn large_values_are_compressed_and_small_values_stay_raw() {
    let root = test_root("encoding");
    let path = database_path(&root);
    let database = Database::open(&path).await.expect("open database");
    let large = large_record("big");
    let small = Record::new().with("id", Field::Text("small".to_owned()));
    database
        .write(move |transaction| {
            transaction.put(Table::Providers, "big", &large)?;
            transaction.put(Table::Providers, "small", &small)
        })
        .await
        .expect("write records");

    assert_eq!(
        stored_encoding(&path, Table::Providers, "big"),
        Some(i64::from(codec::ENCODING_ZSTD))
    );
    assert_eq!(
        stored_encoding(&path, Table::Providers, "small"),
        Some(i64::from(codec::ENCODING_RAW))
    );
    let restored = database
        .read(|transaction| transaction.get::<Record>(Table::Providers, "big"))
        .await
        .expect("read compressed record");
    assert_eq!(restored, Some(large_record("big")));
    drop(database);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn raw_values_that_start_with_the_old_frame_marker_round_trip() {
    let root = test_root("marker-valued");
    let database = Database::open(&database_path(&root))
        .await
        .expect("open database");
    // 0x5A is the old request-log frame marker. Explicit encoding tags mean a
    // raw counter whose first byte happens to be 0x5A is never misread.
    let marked: i64 = 0x5A;
    database
        .write(move |transaction| transaction.put(Table::Meta, "marker-counter", &marked))
        .await
        .expect("write marker-valued counter");
    let restored = database
        .read(|transaction| transaction.get::<i64>(Table::Meta, "marker-counter"))
        .await
        .expect("read marker-valued counter");
    assert_eq!(restored, Some(marked));
    drop(database);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn fold_prefix_aggregates_without_materializing_a_vec() {
    let root = test_root("fold");
    let database = Database::open(&database_path(&root))
        .await
        .expect("open database");
    database
        .write(|transaction| {
            for index in 0..10_i64 {
                transaction.put(Table::Routes, &format!("sum/{index}"), &index)?;
            }
            Ok(())
        })
        .await
        .expect("seed values");
    let total = database
        .read(|transaction| {
            transaction.fold_prefix::<i64, i64, _, Result<i64, StorageError>>(
                Table::Routes,
                "sum/",
                100,
                0,
                |acc, _key, value| Ok(acc + value),
            )
        })
        .await
        .expect("fold values");
    assert_eq!(total, 45);
    drop(database);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn snapshot_round_trip_restores_rows_into_an_empty_database() {
    let root = test_root("snapshot");
    let source = Database::open(&database_path(&root.join("source")))
        .await
        .expect("open source");
    let large = large_record("snap");
    source
        .write(move |transaction| {
            transaction.put(Table::Providers, "snap", &large)?;
            transaction.put(
                Table::Routes,
                "route",
                &Record::new().with("name", Field::Text("value".to_owned())),
            )
        })
        .await
        .expect("seed source");
    let entries = source
        .snapshot_entries(true, 64 * 1024 * 1024)
        .await
        .expect("export snapshot");

    let target = Database::open(&database_path(&root.join("target")))
        .await
        .expect("open target");
    target
        .replace_snapshot_entries(entries)
        .await
        .expect("restore snapshot");
    let restored = target
        .read(|transaction| transaction.get::<Record>(Table::Providers, "snap"))
        .await
        .expect("read restored record");
    assert_eq!(restored, Some(large_record("snap")));
    let route = target
        .read(|transaction| transaction.get::<Record>(Table::Routes, "route"))
        .await
        .expect("read restored route");
    assert_eq!(
        route,
        Some(Record::new().with("name", Field::Text("value".to_owned())))
    );
    drop(source);
    drop(target);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn snapshot_without_request_logs_clears_runtime_counters() {
    let root = test_root("snapshot-runtime");
    let database = Database::open(&database_path(&root))
        .await
        .expect("open database");
    database
        .write(|transaction| transaction.put(Table::Meta, "request_log_count", &42_i64))
        .await
        .expect("seed request log count");
    let entries = database
        .snapshot_entries(false, 64 * 1024 * 1024)
        .await
        .expect("export portable snapshot");
    let count = entries
        .iter()
        .find(|entry| entry.table == Table::Meta && entry.key == "request_log_count")
        .map(|entry| codec::decode_record::<i64>(&entry.value).expect("decode count"));
    assert_eq!(count, Some(0));
    drop(database);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn storage_version_gate_refuses_only_unknown_newer_revisions() {
    let root = test_root("version-gate");
    let path = database_path(&root);
    let database = Database::open(&path).await.expect("open database");
    database
        .write(|transaction| {
            transaction.put(
                Table::Meta,
                "storage_format_version",
                &(STORAGE_FORMAT_VERSION + 1),
            )
        })
        .await
        .expect("stamp newer version");
    drop(database);
    let refused = Database::open(&path).await;
    assert!(matches!(refused, Err(StorageError::Invalid(_))));
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn withdrawn_storage_version_is_restamped_on_open() {
    let root = test_root("withdrawn");
    let path = database_path(&root);
    let database = Database::open(&path).await.expect("open database");
    database
        .write(|transaction| {
            transaction.put(
                Table::Meta,
                "storage_format_version",
                &WITHDRAWN_STORAGE_FORMAT_VERSIONS[0],
            )
        })
        .await
        .expect("stamp withdrawn version");
    drop(database);
    let reopened = Database::open(&path)
        .await
        .expect("reopen withdrawn database");
    let version = reopened
        .read(|transaction| transaction.get::<u32>(Table::Meta, "storage_format_version"))
        .await
        .expect("read version");
    assert_eq!(version, Some(STORAGE_FORMAT_VERSION));
    drop(reopened);
    let _ = fs::remove_dir_all(root);
}

#[cfg(unix)]
#[tokio::test]
async fn refuses_a_symlinked_database_file() {
    let root = test_root("symlink-file");
    fs::create_dir_all(&root).expect("create root");
    let real = root.join("real.sqlite3");
    fs::write(&real, b"").expect("create real file");
    let link = database_path(&root);
    std::os::unix::fs::symlink(&real, &link).expect("create symlink");
    let refused = Database::open(&link).await;
    assert!(
        refused.is_err(),
        "a symlinked database file must be refused"
    );
    let _ = fs::remove_dir_all(root);
}

#[cfg(unix)]
#[tokio::test]
async fn database_files_are_private_and_the_parent_is_left_alone() {
    use std::os::unix::fs::PermissionsExt;

    let root = test_root("private");
    fs::create_dir_all(&root).expect("create shared parent");
    fs::set_permissions(&root, fs::Permissions::from_mode(0o755)).expect("set parent mode");
    let path = database_path(&root.join("db"));
    let database = Database::open(&path).await.expect("open database");
    database
        .write(|transaction| transaction.put(Table::Routes, "x", &1_i64))
        .await
        .expect("write");
    drop(database);

    let shared_mode = fs::metadata(&root)
        .expect("shared parent metadata")
        .permissions()
        .mode()
        & 0o777;
    let created_mode = fs::metadata(path.parent().expect("created parent"))
        .expect("created parent metadata")
        .permissions()
        .mode()
        & 0o777;
    let file_mode = fs::metadata(&path)
        .expect("file metadata")
        .permissions()
        .mode()
        & 0o777;
    assert_eq!(shared_mode, 0o755, "an existing parent keeps its mode");
    assert_eq!(
        created_mode, 0o700,
        "a directory created for the database is private"
    );
    assert_eq!(file_mode, 0o600);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn concurrent_readers_see_a_consistent_snapshot_during_writes() {
    let root = test_root("readers");
    let database = Database::open(&database_path(&root))
        .await
        .expect("open database");
    database
        .write(|transaction| {
            for index in 0..20_i64 {
                transaction.put(Table::Routes, &format!("pair/{index:02}"), &index)?;
            }
            Ok(())
        })
        .await
        .expect("seed pairs");
    let mut readers = Vec::new();
    for _ in 0..6 {
        let database = database.clone();
        readers.push(tokio::spawn(async move {
            for _ in 0..20 {
                let total = database
                    .read(|transaction| {
                        transaction.fold_prefix::<i64, i64, _, Result<i64, StorageError>>(
                            Table::Routes,
                            "pair/",
                            1000,
                            0,
                            |acc, _key, value| Ok(acc + value),
                        )
                    })
                    .await
                    .expect("read total");
                assert_eq!(total, 190);
            }
        }));
    }
    for reader in readers {
        reader.await.expect("reader task");
    }
    drop(database);
    let _ = fs::remove_dir_all(root);
}

#[test]
fn snapshot_validation_rejects_unbounded_records_and_fields() {
    let oversized = SnapshotEntry {
        table: Table::Routes,
        key: "k".repeat(MAX_KEY_BYTES + 1),
        value: codec::encode_record(&1_i64).expect("encode value"),
    };
    assert!(validate_snapshot_entries(&[oversized]).is_err());
}

#[test]
fn snapshot_validation_rejects_runtime_only_tables_in_a_backup() {
    let runtime = SnapshotEntry {
        table: Table::StreamRuns,
        key: "run".to_owned(),
        value: codec::encode_record(&1_i64).expect("encode value"),
    };
    assert!(validate_snapshot_entries(&[runtime]).is_err());
}

#[test]
fn legacy_frame_and_raw_payloads_decode_through_the_snapshot_path() {
    let record = Record::new().with("id", Field::Text("log-1".to_owned()));
    let raw = codec::encode_record(&record).expect("encode record");
    let decoded_raw: Record = codec::decode_request_log_bytes(&raw, None).expect("raw payload");
    assert_eq!(decoded_raw, record);

    let mut frame = vec![0x5A];
    frame.extend(zstd::bulk::compress(&raw, 3).expect("compress frame"));
    let decoded_frame: Record =
        codec::decode_request_log_bytes(&frame, None).expect("legacy frame payload");
    assert_eq!(decoded_frame, record);
}

/// Build a legacy LMDB store with the rows that matter for the import: a
/// versioned metadata table, a large provider record, a request log stored in
/// the old frame layout, and an index in the old compact layout.
fn write_legacy_store(directory: &std::path::Path, version: u32, corrupt_pointer: bool) {
    use heed::types::{Bytes, Str};
    fs::create_dir_all(directory).expect("create legacy directory");
    let mut options = heed::EnvOpenOptions::new().read_txn_without_tls();
    options.map_size(64 * 1024 * 1024).max_dbs(64);
    // SAFETY: the directory was just created by this test and is opened only
    // here, then dropped before the import opens it read-only.
    let env = unsafe { options.open(directory) }.expect("open legacy fixture");
    let mut transaction = env.write_txn().expect("legacy write transaction");
    let meta: heed::Database<Str, Bytes> = env
        .create_database(&mut transaction, Some(Table::Meta.name()))
        .expect("create meta");
    let providers: heed::Database<Str, Bytes> = env
        .create_database(&mut transaction, Some(Table::Providers.name()))
        .expect("create providers");
    let logs: heed::Database<Str, Bytes> = env
        .create_database(&mut transaction, Some(Table::RequestLogs.name()))
        .expect("create request logs");
    let index: heed::Database<Str, Bytes> = env
        .create_database(&mut transaction, Some(Table::RequestLogIndex.name()))
        .expect("create request log index");
    let version_bytes = codec::encode_record(&version).expect("encode version");
    meta.put(&mut transaction, "storage_format_version", &version_bytes)
        .expect("put version");
    meta.put(
        &mut transaction,
        "request_pack_migrated",
        &codec::encode_record(&true).expect("encode marker"),
    )
    .expect("put internal marker");
    let big = codec::encode_record(&large_record("legacy")).expect("encode provider");
    providers
        .put(&mut transaction, "legacy", &big)
        .expect("put provider");
    let log = codec::encode_record(&Record::new().with("id", Field::Text("log-1".to_owned())))
        .expect("encode log");
    let mut frame = vec![0x5A];
    frame.extend(zstd::bulk::compress(&log, 3).expect("compress legacy frame"));
    logs.put(&mut transaction, "log-1", &frame)
        .expect("put legacy frame");
    index
        .put(&mut transaction, "by-id/log-1", &[])
        .expect("put compact index");
    let pack_id = uuid::Uuid::from_u128(7);
    let pack_directory = directory.join("request-packs");
    fs::create_dir_all(&pack_directory).expect("create pack directory");
    let packed = codec::encode_record(&Record::new().with("id", Field::Text("log-2".to_owned())))
        .expect("encode packed log");
    fs::write(
        pack_directory.join(format!("{}.pack", pack_id.simple())),
        &packed,
    )
    .expect("write pack file");
    let mut pointer = Vec::with_capacity(32);
    pointer.extend_from_slice(&[0xfe, b'P', b'K', 1]);
    pointer.extend_from_slice(pack_id.as_bytes());
    pointer.extend_from_slice(&0_u64.to_le_bytes());
    pointer.extend_from_slice(&(packed.len() as u32).to_le_bytes());
    logs.put(&mut transaction, "log-2", &pointer)
        .expect("put pack pointer");
    if corrupt_pointer {
        // Magic with a truncated body: a reference the importer must refuse.
        logs.put(&mut transaction, "log-broken", &pointer[..8])
            .expect("put corrupt pointer");
    }
    transaction.commit().expect("commit legacy fixture");
    env.prepare_for_closing().wait();
}

#[tokio::test]
async fn legacy_lmdb_store_is_imported_verified_and_left_untouched() {
    let root = test_root("legacy-import");
    fs::create_dir_all(&root).expect("create root");
    let legacy = root.join("exoroute.lmdb");
    write_legacy_store(&legacy, STORAGE_FORMAT_VERSION, false);
    let data_before = fs::read(legacy.join("data.mdb")).expect("read legacy data before");

    let path = database_path(&root);
    let database = Database::open(&path).await.expect("import and open");

    let provider = database
        .read(|transaction| transaction.get::<Record>(Table::Providers, "legacy"))
        .await
        .expect("read imported provider");
    assert_eq!(provider, Some(large_record("legacy")));
    let log = database
        .read(|transaction| transaction.get::<Record>(Table::RequestLogs, "log-1"))
        .await
        .expect("read imported log");
    assert_eq!(
        log,
        Some(Record::new().with("id", Field::Text("log-1".to_owned())))
    );
    let packed_log = database
        .read(|transaction| transaction.get::<Record>(Table::RequestLogs, "log-2"))
        .await
        .expect("read log dereferenced from a legacy pack");
    assert_eq!(
        packed_log,
        Some(Record::new().with("id", Field::Text("log-2".to_owned())))
    );
    let index = database
        .read(|transaction| transaction.get::<String>(Table::RequestLogIndex, "by-id/log-1"))
        .await
        .expect("read expanded index");
    assert_eq!(index.as_deref(), Some("log-1"));
    let internal = database
        .read(|transaction| transaction.get::<bool>(Table::Meta, "request_pack_migrated"))
        .await
        .expect("read internal marker");
    assert_eq!(internal, None);
    assert!(fs::symlink_metadata(fs_guard::sidecar(&path, ".importing")).is_err());
    drop(database);

    let data_after = fs::read(legacy.join("data.mdb")).expect("read legacy data after");
    assert_eq!(data_before, data_after, "the legacy store must not change");
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn existing_sqlite_database_ignores_a_legacy_store_beside_it() {
    let root = test_root("legacy-ignored");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    let database = Database::open(&path).await.expect("create database");
    database
        .write(|transaction| transaction.put(Table::Routes, "native", &7_i64))
        .await
        .expect("write native row");
    drop(database);

    write_legacy_store(&root.join("exoroute.lmdb"), STORAGE_FORMAT_VERSION, false);
    let reopened = Database::open(&path).await.expect("reopen database");
    let native = reopened
        .read(|transaction| transaction.get::<i64>(Table::Routes, "native"))
        .await
        .expect("read native row");
    assert_eq!(native, Some(7));
    let imported = reopened
        .read(|transaction| transaction.get::<Record>(Table::Providers, "legacy"))
        .await
        .expect("read absent legacy row");
    assert!(imported.is_none());
    drop(reopened);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn failed_legacy_import_publishes_nothing_and_removes_its_temporary_file() {
    let root = test_root("legacy-broken");
    fs::create_dir_all(&root).expect("create root");
    let legacy = root.join("exoroute.lmdb");
    write_legacy_store(&legacy, STORAGE_FORMAT_VERSION, true);
    let path = database_path(&root);
    let refused = Database::open(&path).await;
    assert!(
        refused.is_err(),
        "a malformed pack reference must stop the import"
    );
    assert!(
        fs::symlink_metadata(&path).is_err(),
        "no final database may appear"
    );
    assert!(
        fs::symlink_metadata(fs_guard::sidecar(&path, ".importing")).is_err(),
        "the unpublished import file must be removed"
    );
    assert!(
        legacy.join("data.mdb").is_file(),
        "the legacy store must remain"
    );
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn unsupported_legacy_version_fails_without_publishing_a_database() {
    let root = test_root("legacy-refused");
    fs::create_dir_all(&root).expect("create root");
    write_legacy_store(
        &root.join("exoroute.lmdb"),
        STORAGE_FORMAT_VERSION + 9,
        false,
    );
    let path = database_path(&root);
    let refused = Database::open(&path).await;
    assert!(matches!(refused, Err(StorageError::Invalid(_))));
    assert!(
        fs::symlink_metadata(&path).is_err(),
        "no final database may appear"
    );
    let _ = fs::remove_dir_all(root);
}

fn remove_database_files(path: &std::path::Path) {
    for suffix in ["", "-wal", "-shm"] {
        let _ = fs::remove_file(fs_guard::sidecar(path, suffix));
    }
}

async fn seed_database(path: &std::path::Path) {
    let database = Database::open(path).await.expect("open database");
    database
        .write(|transaction| transaction.put(Table::Meta, "seed", &1_i64))
        .await
        .expect("write seed row");
}

#[tokio::test]
async fn removed_database_is_not_recreated_when_identity_marker_exists() {
    let root = test_root("removed");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    seed_database(&path).await;
    assert!(
        fs_guard::sidecar(&path, ".identity").is_file(),
        "opening a populated database writes the identity marker"
    );
    remove_database_files(&path);

    let refused = Database::open(&path).await;
    assert!(
        matches!(refused, Err(StorageError::Corrupt(_))),
        "a missing database with a marker must be reported, not recreated"
    );
    assert!(
        fs::symlink_metadata(&path).is_err(),
        "no empty database may take the place of the missing file"
    );
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn emptied_database_is_refused_and_stays_empty() {
    let root = test_root("emptied");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    seed_database(&path).await;
    fs::OpenOptions::new()
        .write(true)
        .open(&path)
        .and_then(|file| file.set_len(0))
        .expect("truncate database");

    let refused = Database::open(&path).await;
    assert!(matches!(refused, Err(StorageError::Corrupt(_))));
    assert_eq!(fs::metadata(&path).expect("metadata").len(), 0);
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn damaged_database_fails_quick_check_and_is_not_modified() {
    let root = test_root("damaged");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    seed_database(&path).await;
    // A leftover write-ahead log holds valid copies of the first pages, which
    // SQLite would read in place of the damaged main file. Remove it so the
    // damaged header is what gets checked.
    for suffix in ["-wal", "-shm"] {
        let _ = fs::remove_file(fs_guard::sidecar(&path, suffix));
    }
    let mut bytes = fs::read(&path).expect("read database");
    bytes[..16].copy_from_slice(&[0xff; 16]);
    fs::write(&path, &bytes).expect("damage header");

    let refused = Database::open(&path).await;
    assert!(matches!(refused, Err(StorageError::Corrupt(_))));
    assert_eq!(
        fs::read(&path).expect("read database"),
        bytes,
        "a failed check must leave the file as it was found"
    );
    let _ = fs::remove_dir_all(root);
}

// Windows refuses to rename a file that is open, so the replace-while-open
// scenario can only be produced on Unix.
#[cfg(unix)]
#[tokio::test]
async fn replaced_database_file_stops_reads_and_writes() {
    let root = test_root("replaced");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    let database = Database::open(&path).await.expect("open database");
    database
        .write(|transaction| transaction.put(Table::Meta, "before", &1_i64))
        .await
        .expect("write before replacement");
    database
        .verify_file()
        .await
        .expect("opened file is current");

    let moved = root.join("moved.sqlite3");
    fs::rename(&path, &moved).expect("move database aside");
    fs::copy(&moved, &path).expect("put a copy in place");

    assert!(matches!(
        database.verify_file().await,
        Err(StorageError::Corrupt(_))
    ));
    assert!(!database.is_healthy());
    let write = database
        .write(|transaction| transaction.put(Table::Meta, "after", &2_i64))
        .await;
    assert!(matches!(write, Err(StorageError::Corrupt(_))));
    let read = database
        .read(|transaction| transaction.get::<i64>(Table::Meta, "seed"))
        .await;
    assert!(matches!(read, Err(StorageError::Corrupt(_))));
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn snapshots_are_verified_and_only_the_newest_seven_are_kept() {
    let root = test_root("snapshots");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    let database = Database::open(&path).await.expect("open database");
    database
        .write(|transaction| transaction.put(Table::Meta, "snapshot_marker", &1_i64))
        .await
        .expect("write marker");

    let mut created = Vec::new();
    for _ in 0..9 {
        created.push(database.backup().await.expect("create snapshot"));
        tokio::time::sleep(Duration::from_millis(2)).await;
    }

    let kept = fs::read_dir(root.join("backups"))
        .expect("read backup directory")
        .filter(|entry| {
            entry
                .as_ref()
                .is_ok_and(|e| e.file_type().is_ok_and(|t| t.is_file()))
        })
        .count();
    assert_eq!(kept, 7, "retention keeps the newest seven snapshots");
    assert!(!created[0].exists(), "the oldest snapshot is removed");

    let latest = created.last().expect("a snapshot was created");
    let copy =
        rusqlite::Connection::open_with_flags(latest, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .expect("open snapshot");
    let check: String = copy
        .query_row("PRAGMA quick_check", [], |row| row.get(0))
        .expect("quick_check snapshot");
    assert_eq!(check, "ok");
    let marked: i64 = copy
        .query_row(
            "SELECT count(*) FROM meta WHERE key = 'snapshot_marker'",
            [],
            |row| row.get(0),
        )
        .expect("read marker");
    assert_eq!(marked, 1, "the snapshot carries the committed data");
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn leftover_write_ahead_log_blocks_legacy_import() {
    let root = test_root("stale-wal");
    fs::create_dir_all(&root).expect("create root");
    write_legacy_store(&root.join("exoroute.lmdb"), STORAGE_FORMAT_VERSION, false);
    let path = database_path(&root);
    fs::write(fs_guard::sidecar(&path, "-wal"), b"stale log").expect("write stale log");

    let refused = Database::open(&path).await;
    assert!(
        refused.is_err(),
        "a write-ahead log from an earlier database must block the import"
    );
    assert!(
        fs::symlink_metadata(&path).is_err(),
        "the import must not publish a database"
    );
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn configuration_snapshots_keep_twenty_and_leave_daily_ones_alone() {
    use crate::infra::storage::backup::SnapshotKind;
    use crate::infra::storage::recovery;
    let root = test_root("config-snapshots");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    let backups = root.join("backups");
    let database = Database::open(&path).await.expect("open database");
    database.backup().await.expect("daily snapshot");
    for _ in 0..22 {
        database
            .snapshot(SnapshotKind::Config)
            .await
            .expect("config snapshot");
        tokio::time::sleep(Duration::from_millis(2)).await;
    }
    let config = crate::infra::storage::backup::snapshot_files(&backups, SnapshotKind::Config)
        .expect("list config snapshots");
    let daily = crate::infra::storage::backup::snapshot_files(&backups, SnapshotKind::Daily)
        .expect("list daily snapshots");
    assert_eq!(
        config.len(),
        20,
        "configuration snapshots keep the newest twenty"
    );
    assert_eq!(
        daily.len(),
        1,
        "daily snapshots are not pruned by config retention"
    );
    let listed = recovery::list_snapshots(&backups).expect("list all snapshots");
    assert_eq!(listed.len(), 21);
}

#[tokio::test]
async fn untracked_writes_do_not_mark_configuration_changes() {
    let root = test_root("untracked");
    fs::create_dir_all(&root).expect("create root");
    let database = Database::open(&database_path(&root))
        .await
        .expect("open database");
    database
        .write_untracked(|transaction| transaction.put(Table::Meta, "telemetry_tick", &1_i64))
        .await
        .expect("untracked write");
    assert!(!database.configuration_settled(Duration::ZERO));
    database
        .write(|transaction| transaction.put(Table::Meta, "provider_name", &1_i64))
        .await
        .expect("tracked write");
    assert!(database.configuration_settled(Duration::ZERO));
    database.clear_configuration_change();
    assert!(!database.configuration_settled(Duration::ZERO));
}

#[tokio::test]
async fn recover_restores_the_newest_verified_snapshot_and_quarantines_the_damaged_file() {
    use crate::infra::storage::recovery::{self, RecoverOutcome};
    let root = test_root("recover");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    let backups = root.join("backups");
    {
        let database = Database::open(&path).await.expect("open database");
        database
            .write(|transaction| transaction.put(Table::Meta, "kept_marker", &7_i64))
            .await
            .expect("write marker");
        database.backup().await.expect("snapshot");
    }
    remove_database_files(&path);
    fs::write(&path, vec![0xAB_u8; 8192]).expect("write garbage");

    assert!(
        recovery::inspect(&path)
            .expect("inspect")
            .integrity
            .is_err()
    );
    let outcome = recovery::recover(&path, &backups, false).expect("recover");
    let RecoverOutcome::Restored(restored) = outcome else {
        panic!("a damaged database must be restored");
    };
    assert!(
        restored
            .quarantine
            .join(path.file_name().expect("name"))
            .exists()
    );
    assert!(restored.salvaged.is_some());

    let database = Database::open(&path)
        .await
        .expect("reopen restored database");
    let marker: Option<i64> = database
        .read(|transaction| transaction.get(Table::Meta, "kept_marker"))
        .await
        .expect("read marker");
    assert_eq!(marker, Some(7));
}

#[tokio::test]
async fn salvage_copies_readable_rows_and_refuses_an_existing_destination() {
    use crate::infra::storage::recovery;
    let root = test_root("salvage");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    {
        let database = Database::open(&path).await.expect("open database");
        database
            .write(|transaction| transaction.put(Table::Meta, "salvage_marker", &3_i64))
            .await
            .expect("write marker");
    }
    let destination = root.join("salvaged.sqlite3");
    let tables = recovery::salvage(&path, &destination).expect("salvage");
    let meta = tables
        .iter()
        .find(|table| table.table == Table::Meta.name())
        .expect("meta report");
    assert!(meta.rows >= 1);
    assert!(meta.error.is_none());
    assert!(recovery::salvage(&path, &destination).is_err());
}

#[tokio::test]
async fn a_changed_byte_in_a_row_is_reported_as_corrupt_while_quick_check_passes() {
    let root = test_root("row-checksum");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    {
        let database = Database::open(&path).await.expect("open database");
        database
            .write(|transaction| transaction.put(Table::Meta, "checked", &12345_i64))
            .await
            .expect("write row");
    }
    let raw = rusqlite::Connection::open(&path).expect("open raw connection");
    let mut stored: Vec<u8> = raw
        .query_row("SELECT value FROM meta WHERE key = 'checked'", [], |row| {
            row.get(0)
        })
        .expect("read stored bytes");
    let last = stored.len() - 1;
    stored[last] ^= 0x01;
    raw.execute(
        "UPDATE meta SET value = ?1 WHERE key = 'checked'",
        rusqlite::params![stored],
    )
    .expect("damage one byte");
    drop(raw);

    let database = Database::open(&path).await.expect("reopen database");
    let read = database
        .read(|transaction| transaction.get::<i64>(Table::Meta, "checked"))
        .await;
    assert!(
        matches!(read, Err(StorageError::Corrupt(_))),
        "a changed byte must be reported, got {read:?}"
    );
    assert!(
        database.verify_file().await.is_ok(),
        "the file itself is intact"
    );
}

#[tokio::test]
async fn rows_without_a_checksum_are_filled_in_on_open() {
    let root = test_root("row-backfill");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    {
        let database = Database::open(&path).await.expect("open database");
        database
            .write(|transaction| transaction.put(Table::Meta, "unsummed", &9_i64))
            .await
            .expect("write row");
    }
    let raw = rusqlite::Connection::open(&path).expect("open raw connection");
    raw.execute("UPDATE meta SET checksum = NULL", [])
        .expect("clear checksums");
    drop(raw);

    let database = Database::open(&path).await.expect("reopen database");
    let value: Option<i64> = database
        .read(|transaction| transaction.get(Table::Meta, "unsummed"))
        .await
        .expect("read row");
    assert_eq!(value, Some(9));
    let raw = rusqlite::Connection::open(&path).expect("open raw connection");
    let missing: i64 = raw
        .query_row(
            "SELECT count(*) FROM meta WHERE checksum IS NULL",
            [],
            |row| row.get(0),
        )
        .expect("count unsummed rows");
    assert_eq!(missing, 0);
}

#[tokio::test]
async fn a_database_on_a_local_directory_is_not_refused_as_network_storage() {
    let root = test_root("local-filesystem");
    fs::create_dir_all(&root).expect("create root");
    Database::open(&database_path(&root))
        .await
        .expect("a local temporary directory is accepted");
}

#[tokio::test]
async fn request_logs_are_stored_in_their_own_file() {
    let root = test_root("request-log-file");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    let database = Database::open(&path).await.expect("open database");
    database
        .write_untracked(|transaction| transaction.put(Table::RequestLogs, "log-1", &1_i64))
        .await
        .expect("write request log");
    database
        .write(|transaction| transaction.put(Table::Meta, "config-row", &2_i64))
        .await
        .expect("write configuration");
    assert_eq!(
        database.request_log_path(),
        root.join("exoroute.requests.sqlite3")
    );

    let main = rusqlite::Connection::open(&path).expect("open main file");
    let in_main: i64 = main
        .query_row("SELECT count(*) FROM request_logs", [], |row| row.get(0))
        .expect("count main request logs");
    assert_eq!(
        in_main, 0,
        "request logs must not be written to the main file"
    );
    let in_logs: i64 = rusqlite::Connection::open(database.request_log_path())
        .expect("open request-log file")
        .query_row("SELECT count(*) FROM request_logs", [], |row| row.get(0))
        .expect("count request-log file rows");
    assert_eq!(in_logs, 1);

    let read_back: Option<i64> = database
        .read(|transaction| transaction.get(Table::RequestLogs, "log-1"))
        .await
        .expect("read request log");
    assert_eq!(read_back, Some(1));
}

#[tokio::test]
async fn request_logs_left_in_the_main_file_move_to_the_request_log_file_on_open() {
    let root = test_root("request-log-move");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    let requests_path = root.join("exoroute.requests.sqlite3");
    drop(Database::open(&path).await.expect("create database"));

    // Simulate a database written before the split: rows in the main file.
    let raw = rusqlite::Connection::open(&path).expect("open main file");
    for key in ["legacy-a", "legacy-b", "legacy-c"] {
        let bytes = codec::encode_record(&5_i64).expect("encode record");
        let (encoding, stored) =
            codec::encode_stored(Table::RequestLogs, &bytes).expect("encode stored");
        raw.execute(
            "INSERT INTO request_logs (key, encoding, value, checksum) VALUES (?1, ?2, ?3, 0)",
            rusqlite::params![key, i64::from(encoding), &*stored],
        )
        .expect("insert legacy row");
    }
    drop(raw);

    let database = Database::open(&path).await.expect("reopen and migrate");
    let moved: Option<i64> = database
        .read(|transaction| transaction.get(Table::RequestLogs, "legacy-b"))
        .await
        .expect("read moved row");
    assert_eq!(moved, Some(5));
    let left_behind: i64 = rusqlite::Connection::open(&path)
        .expect("open main file")
        .query_row("SELECT count(*) FROM request_logs", [], |row| row.get(0))
        .expect("count main rows");
    assert_eq!(left_behind, 0);
    let in_logs: i64 = rusqlite::Connection::open(&requests_path)
        .expect("open request-log file")
        .query_row("SELECT count(*) FROM request_logs", [], |row| row.get(0))
        .expect("count request-log rows");
    assert_eq!(in_logs, 3);
}

#[test]
fn windows_drive_roots_are_derived_from_canonical_paths() {
    use super::fs_guard::windows_drive_root;
    assert_eq!(windows_drive_root(r"C:\data\x").as_deref(), Some(r"C:\"));
    assert_eq!(windows_drive_root(r"\\?\D:\data").as_deref(), Some(r"D:\"));
    assert_eq!(
        windows_drive_root(r"\\?\UNC\nas\share\db").as_deref(),
        Some(r"\\nas\share\")
    );
    assert_eq!(
        windows_drive_root(r"\\nas\share\db").as_deref(),
        Some(r"\\nas\share\")
    );
    assert_eq!(windows_drive_root("/unix/path"), None);
}

/// Measures how long open takes to backfill checksums on a database with many
/// rows written before the checksum column existed. Run by hand with
/// `cargo test backfill_timing -- --ignored --nocapture`.
#[tokio::test]
#[ignore = "manual timing measurement"]
async fn backfill_timing_on_a_large_database() {
    const ROWS: usize = 200_000;
    let root = test_root("backfill-timing");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    drop(Database::open(&path).await.expect("create database"));
    {
        let mut raw = rusqlite::Connection::open(&path).expect("open raw connection");
        let transaction = raw.transaction().expect("begin");
        for index in 0..ROWS {
            let key = format!("row-{index:08}");
            let bytes = codec::encode_record(&(index as i64)).expect("encode");
            let (encoding, stored) =
                codec::encode_stored(Table::UsageMinutes, &bytes).expect("encode stored");
            transaction
                .execute(
                    "INSERT INTO usage_minutes (key, encoding, value, checksum) VALUES (?1, ?2, ?3, NULL)",
                    rusqlite::params![key, i64::from(encoding), &*stored],
                )
                .expect("insert");
        }
        transaction.commit().expect("commit");
    }
    let started = std::time::Instant::now();
    drop(Database::open(&path).await.expect("open and backfill"));
    let elapsed = started.elapsed();
    let raw = rusqlite::Connection::open(&path).expect("open raw connection");
    let missing: i64 = raw
        .query_row(
            "SELECT count(*) FROM usage_minutes WHERE checksum IS NULL",
            [],
            |row| row.get(0),
        )
        .expect("count");
    assert_eq!(missing, 0);
    println!("backfill of {ROWS} rows took {elapsed:?}");
}

#[tokio::test]
async fn a_damaged_request_log_file_is_quarantined_and_the_database_is_left_alone() {
    use crate::infra::storage::recovery::{self, RecoverOutcome};
    let root = test_root("requests-recover");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    let backups = root.join("backups");
    {
        let database = Database::open(&path).await.expect("open database");
        database
            .write(|transaction| transaction.put(Table::Meta, "kept_marker", &11_i64))
            .await
            .expect("write configuration");
        database
            .write_untracked(|transaction| transaction.put(Table::RequestLogs, "log", &1_i64))
            .await
            .expect("write request log");
    }
    let requests = root.join("exoroute.requests.sqlite3");
    remove_database_files(&requests);
    fs::write(&requests, vec![0xCD_u8; 8192]).expect("damage request-log file");

    let outcome = recovery::recover(&path, &backups, false).expect("recover");
    let RecoverOutcome::RequestLogsReset(quarantine) = outcome else {
        panic!("only the request-log file was damaged");
    };
    assert!(quarantine.join("exoroute.requests.sqlite3").exists());

    let database = Database::open(&path).await.expect("reopen");
    let marker: Option<i64> = database
        .read(|transaction| transaction.get(Table::Meta, "kept_marker"))
        .await
        .expect("read configuration");
    assert_eq!(marker, Some(11), "configuration is untouched");
    let logs: Option<i64> = database
        .read(|transaction| transaction.get(Table::RequestLogs, "log"))
        .await
        .expect("read request logs");
    assert_eq!(logs, None, "the request-log file starts empty");
}

#[tokio::test]
async fn after_a_checkpoint_the_main_file_alone_holds_every_commit() {
    let root = test_root("checkpoint-copy");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    let database = Database::open(&path).await.expect("open database");
    database
        .write(|transaction| transaction.put(Table::Meta, "copied_marker", &21_i64))
        .await
        .expect("write configuration");
    database.checkpoint().await.expect("checkpoint");

    let copy = root.join("copy.sqlite3");
    fs::copy(&path, &copy).expect("copy only the main file");
    let connection =
        rusqlite::Connection::open_with_flags(&copy, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .expect("open copy");
    let value: i64 = connection
        .query_row(
            "SELECT count(*) FROM meta WHERE key = 'copied_marker'",
            [],
            |row| row.get(0),
        )
        .expect("query copy");
    assert_eq!(value, 1, "the checkpointed main file holds the commit");
}

/// Measures the one-time move of request logs from a database written before
/// the split. Run by hand with
/// `cargo test --release migration_timing -- --ignored --nocapture`.
#[tokio::test]
#[ignore = "manual timing measurement"]
async fn migration_timing_for_request_logs_in_the_main_file() {
    const ROWS: usize = 100_000;
    const ROW_BYTES: usize = 1024;
    let root = test_root("migration-timing");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    drop(Database::open(&path).await.expect("create database"));
    {
        let mut raw = rusqlite::Connection::open(&path).expect("open raw connection");
        let transaction = raw.transaction().expect("begin");
        for index in 0..ROWS {
            let key = format!("log-{index:09}");
            // Varied bytes so compression does not shrink the rows to nothing.
            let payload: Vec<u8> = (0..ROW_BYTES)
                .map(|offset| ((index * 31 + offset * 17) % 251) as u8)
                .collect();
            let bytes = codec::encode_record(&payload).expect("encode");
            let (encoding, stored) =
                codec::encode_stored(Table::RequestLogs, &bytes).expect("encode stored");
            transaction
                .execute(
                    "INSERT INTO request_logs (key, encoding, value, checksum) VALUES (?1, ?2, ?3, NULL)",
                    rusqlite::params![key, i64::from(encoding), &*stored],
                )
                .expect("insert");
        }
        transaction.commit().expect("commit");
    }
    let size_mb = fs::metadata(&path).expect("stat").len() as f64 / 1_048_576.0;
    let started = std::time::Instant::now();
    let database = Database::open(&path).await.expect("open and migrate");
    let elapsed = started.elapsed();
    let moved: i64 = rusqlite::Connection::open(database.request_log_path())
        .expect("open request-log file")
        .query_row("SELECT count(*) FROM request_logs", [], |row| row.get(0))
        .expect("count");
    let left: i64 = rusqlite::Connection::open(&path)
        .expect("open main")
        .query_row("SELECT count(*) FROM request_logs", [], |row| row.get(0))
        .expect("count");
    assert_eq!(moved, ROWS as i64);
    assert_eq!(left, 0);
    println!(
        "migration of {ROWS} rows of {ROW_BYTES} bytes (main file {size_mb:.1} MiB) took {elapsed:?}"
    );
}

fn auth_record(password_hash: &str) -> Record {
    let mut record = Record::default();
    record.insert("password_hash", Field::Text(password_hash.to_owned()));
    record.insert("must_change_password", Field::Bool(false));
    record
}

fn key_record(label: &str) -> Record {
    let mut record = Record::default();
    record.insert("label", Field::Text(label.to_owned()));
    record
}

/// Snapshot holds the old password, key-a and a live session. After it, the
/// password changes, key-a is deleted, key-b is created and the session ends.
/// Returns the backup directory the snapshot was written to.
async fn snapshot_then_change_security_state(path: &std::path::Path) -> PathBuf {
    let backups;
    {
        let database = Database::open(path).await.expect("open database");
        database
            .write(|transaction| {
                transaction.put(Table::AdminAuth, "singleton", &auth_record("old-hash"))?;
                transaction.put(Table::ApiKeys, "key-a", &key_record("a"))?;
                transaction.put(Table::AdminSessionFamilies, "family", &key_record("s"))
            })
            .await
            .expect("seed snapshot state");
        database.backup().await.expect("snapshot");
        backups = database.backup_directory().to_path_buf();
    }
    let database = Database::open(path).await.expect("reopen database");
    database
        .write(|transaction| {
            transaction.put(Table::AdminAuth, "singleton", &auth_record("new-hash"))?;
            transaction.delete(Table::ApiKeys, "key-a")?;
            transaction.put(Table::ApiKeys, "key-b", &key_record("b"))
        })
        .await
        .expect("change security state after the snapshot");
    backups
}

#[tokio::test]
async fn restore_keeps_current_credentials_and_ends_every_session() {
    use crate::infra::storage::recovery;
    let root = test_root("restore-current");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    let backups = snapshot_then_change_security_state(&path).await;

    let snapshot = recovery::newest_verified_snapshot(&backups)
        .expect("list snapshots")
        .expect("a verified snapshot");
    let outcome = recovery::restore_snapshot(&path, &backups, &snapshot.path).expect("restore");
    assert!(
        !outcome.key_rotation_required,
        "the current file was readable"
    );

    let database = Database::open(&path)
        .await
        .expect("reopen restored database");
    let (auth, key_a, key_b, family): (
        Option<Record>,
        Option<Record>,
        Option<Record>,
        Option<Record>,
    ) = database
        .read(|transaction| {
            Ok((
                transaction.get(Table::AdminAuth, "singleton")?,
                transaction.get(Table::ApiKeys, "key-a")?,
                transaction.get(Table::ApiKeys, "key-b")?,
                transaction.get(Table::AdminSessionFamilies, "family")?,
            ))
        })
        .await
        .expect("read restored state");
    assert_eq!(
        auth.and_then(|record| record.text("password_hash").ok().map(str::to_owned)),
        Some("new-hash".to_owned()),
        "the newest admin password survives the restore"
    );
    assert!(key_a.is_none(), "a deleted key is not revived");
    assert!(key_b.is_some(), "a key created after the snapshot is kept");
    assert!(family.is_none(), "restore ends every admin session");
}

#[tokio::test]
async fn restore_with_damaged_current_file_forces_password_change_and_key_rotation() {
    use crate::infra::storage::recovery::{self, RecoverOutcome};
    let root = test_root("recover-damaged");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    let backups = snapshot_then_change_security_state(&path).await;
    remove_database_files(&path);
    fs::write(&path, vec![0xAB_u8; 8192]).expect("write garbage");

    let RecoverOutcome::Restored(restored) =
        recovery::recover(&path, &backups, false).expect("recover")
    else {
        panic!("a damaged database must be restored");
    };
    assert!(restored.key_rotation_required);

    let database = Database::open(&path)
        .await
        .expect("reopen restored database");
    let (auth, family): (Option<Record>, Option<Record>) = database
        .read(|transaction| {
            Ok((
                transaction.get(Table::AdminAuth, "singleton")?,
                transaction.get(Table::AdminSessionFamilies, "family")?,
            ))
        })
        .await
        .expect("read restored state");
    let auth = auth.expect("admin credential restored from the snapshot");
    assert!(
        auth.boolean("must_change_password").expect("flag"),
        "the admin must set a new password after an unverifiable restore"
    );
    assert!(family.is_none(), "restore ends every admin session");
}
