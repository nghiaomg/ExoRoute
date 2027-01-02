//! Stored value encoding and compression.

use super::super::*;
use super::support::*;
use crate::infra::storage::codec;
use crate::infra::storage::{Field, Record, Table};
use std::fs;

/// Read the stored encoding tag of one row straight from the database file.
/// Tests use this to prove which compression form was written.
fn stored_encoding(path: &std::path::Path, table: Table, key: &str) -> Option<i64> {
    let connection =
        rusqlite::Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .expect("open database file read-only");
    let sql = format!("SELECT encoding FROM {} WHERE key = ?1", table.name());
    connection.query_row(&sql, [key], |row| row.get(0)).ok()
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
