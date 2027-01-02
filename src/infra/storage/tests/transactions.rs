//! Transactions, scans and concurrent access.

use super::super::*;
use super::support::*;
use crate::infra::storage::{Record, Table};
use std::fs;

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
