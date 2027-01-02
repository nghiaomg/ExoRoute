//! Fixtures shared by the storage tests.

use super::super::*;
use crate::infra::storage::{Field, Record, Table};
use std::{fs, path::PathBuf};

pub(super) fn test_root(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "exoroute-storage-{label}-{}",
        uuid::Uuid::new_v4().simple()
    ))
}

pub(super) fn database_path(root: &std::path::Path) -> PathBuf {
    root.join("exoroute.sqlite3")
}

pub(super) fn large_record(label: &str) -> Record {
    Record::new()
        .with("id", Field::Text(label.to_owned()))
        .with("payload", Field::Text("provider-config-line\n".repeat(200)))
}

pub(super) fn remove_database_files(path: &std::path::Path) {
    for suffix in ["", "-wal", "-shm"] {
        let _ = fs::remove_file(fs_guard::sidecar(path, suffix));
    }
}

pub(super) async fn seed_database(path: &std::path::Path) {
    let database = Database::open(path).await.expect("open database");
    database
        .write(|transaction| transaction.put(Table::Meta, "seed", &1_i64))
        .await
        .expect("write seed row");
}
