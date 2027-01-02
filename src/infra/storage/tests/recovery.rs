//! Automatic snapshots, recovery, salvage and restore.

use super::super::*;
use super::support::*;
use crate::infra::storage::{Field, Record, Table};
use std::{fs, path::PathBuf, time::Duration};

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
