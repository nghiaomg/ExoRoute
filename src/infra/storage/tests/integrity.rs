//! Damage detection and row checksums.

use super::super::*;
use super::support::*;
use crate::infra::storage::Table;
use crate::infra::storage::codec;
use std::fs;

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
