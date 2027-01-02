//! Snapshot export, import and validation.

use super::super::*;
use super::support::*;
use crate::infra::storage::codec;
use crate::infra::storage::{Field, Record, Table};
use std::fs;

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
