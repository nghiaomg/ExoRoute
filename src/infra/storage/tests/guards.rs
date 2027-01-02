//! Refusals at open: paths, permissions, identity and storage version.

use super::super::*;
use super::support::*;
use crate::infra::storage::Table;
use std::fs;

/// The layout an installation has when it last ran a release before 0.2.9.
fn write_unimported_store(root: &std::path::Path) -> std::path::PathBuf {
    let store = root.join("exoroute.lmdb");
    fs::create_dir_all(&store).expect("create older store directory");
    fs::write(store.join("data.mdb"), b"older data").expect("write older data file");
    store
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
async fn an_unimported_older_store_stops_startup_instead_of_creating_an_empty_database() {
    let root = test_root("unimported");
    let store = write_unimported_store(&root);
    let path = root.join("exoroute.sqlite3");

    let error = Database::open(&path).await.err().expect("open is refused");

    assert!(error.to_string().contains("0.2.9"), "{error}");
    assert!(!path.exists(), "no empty database may be created");
    assert_eq!(
        fs::read(store.join("data.mdb")).expect("older data"),
        b"older data"
    );
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn an_existing_database_ignores_the_older_store_left_beside_it() {
    let root = test_root("older-ignored");
    fs::create_dir_all(&root).expect("create root");
    let path = database_path(&root);
    drop(Database::open(&path).await.expect("create database"));
    write_unimported_store(&root);

    Database::open(&path)
        .await
        .expect("reopen with the older store present");
    let _ = fs::remove_dir_all(root);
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
async fn a_database_on_a_local_directory_is_not_refused_as_network_storage() {
    let root = test_root("local-filesystem");
    fs::create_dir_all(&root).expect("create root");
    Database::open(&database_path(&root))
        .await
        .expect("a local temporary directory is accepted");
}

#[test]
fn windows_drive_roots_are_derived_from_canonical_paths() {
    use super::super::fs_guard::windows_drive_root;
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
