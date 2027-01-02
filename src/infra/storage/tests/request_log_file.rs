//! Request logs in their own database file.

use super::super::*;
use super::support::*;
use crate::infra::storage::Table;
use crate::infra::storage::codec;
use std::fs;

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
