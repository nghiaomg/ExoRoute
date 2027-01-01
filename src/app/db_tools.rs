//! Operator commands for the database file: `exoroute db ...`.
//!
//! Commands that only read (`check`, `backup`, `list`, `salvage`) work while
//! the server runs. Commands that replace database files (`restore`,
//! `recover`) take the database lock first, so they fail while the server is up.

use crate::config::Config;
use crate::infra::storage::recovery::{self, RecoverOutcome, TableReport};
use std::{error::Error, path::Path};

type CommandResult = Result<(), Box<dyn Error>>;

pub(crate) fn run(args: &[String], yes: bool) -> CommandResult {
    let app_dir = crate::config::app_dir().map_err(std::io::Error::other)?;
    let env_file = app_dir.join(".env");
    if env_file.exists() {
        dotenvy::from_path(&env_file)?;
    }
    let config = Config::from_env_deferred_operational(app_dir).map_err(std::io::Error::other)?;
    match args.first().map(String::as_str) {
        Some("check") => check(&config),
        Some("backup") => backup(&config),
        Some("list") => list(&config),
        Some("restore") => restore(&config, args.get(1).map(String::as_str), yes),
        Some("recover") => recover(&config, args.iter().any(|arg| arg == "force"), yes),
        Some("salvage") => salvage(
            args.get(1).map(String::as_str),
            args.get(2).map(String::as_str),
        ),
        _ => Err(
            "usage: exoroute db check|backup|list|restore <snapshot>|recover|salvage <src> <dst>"
                .into(),
        ),
    }
}

fn print_tables(tables: &[TableReport]) {
    for table in tables {
        match &table.error {
            None => println!("  {:<28} {:>10} rows", table.table, table.rows),
            Some(error) => println!(
                "  {:<28} {:>10} rows, unreadable after this point: {error}",
                table.table, table.rows
            ),
        }
    }
}

fn check(config: &Config) -> CommandResult {
    let path = &config.database_path;
    if !path.exists() {
        return Err(format!("database file '{}' does not exist", path.display()).into());
    }
    let report = recovery::inspect(path)?;
    println!("database: {}", path.display());
    match &report.integrity {
        Ok(()) => println!("integrity: ok"),
        Err(error) => println!("integrity: FAILED: {error}"),
    }
    print_tables(&report.tables);
    let requests_path = crate::infra::storage::request_log_path_for(path)?;
    let requests = recovery::inspect(&requests_path)?;
    println!("request logs: {}", requests_path.display());
    match &requests.integrity {
        Ok(()) => println!("integrity: ok"),
        Err(error) => println!("integrity: FAILED: {error}"),
    }
    if recovery::has_pending_write_ahead_log(path) {
        println!(
            "note: a write-ahead log (-wal) is present. Copy files only with it, or use 'exoroute db backup'."
        );
    }
    if report.is_healthy() && requests.is_healthy() {
        Ok(())
    } else {
        Err("the database failed its check; see 'exoroute db recover'".into())
    }
}

fn backup(config: &Config) -> CommandResult {
    let written = recovery::manual_snapshot(&config.database_path, &config.backup_dir)?;
    println!("snapshot written and verified: {}", written.display());
    Ok(())
}

fn list(config: &Config) -> CommandResult {
    let snapshots = recovery::list_snapshots(&config.backup_dir)?;
    if snapshots.is_empty() {
        println!("no snapshots in {}", config.backup_dir.display());
        return Ok(());
    }
    for snapshot in snapshots {
        let status = match recovery::verify_database_file(&snapshot.path) {
            Ok(()) => "verified",
            Err(_) => "FAILS VERIFICATION",
        };
        println!(
            "{:<6} {}  {:>12} bytes  {status}  {}",
            format!("{:?}", snapshot.kind).to_lowercase(),
            snapshot.created_millis,
            snapshot.bytes,
            snapshot.path.display()
        );
    }
    Ok(())
}

fn restore(config: &Config, snapshot: Option<&str>, yes: bool) -> CommandResult {
    let snapshot = snapshot.ok_or("usage: exoroute db restore <snapshot> --yes")?;
    let snapshot = Path::new(snapshot);
    recovery::verify_database_file(snapshot)
        .map_err(|error| format!("the snapshot is not usable: {error}"))?;
    if !yes {
        println!(
            "This replaces {} with {}. The current files are moved to the quarantine directory under {}.",
            config.database_path.display(),
            snapshot.display(),
            config.backup_dir.display()
        );
        println!("Stop ExoRoute first, then run the same command with --yes.");
        return Ok(());
    }
    let _lock = crate::infra::db::lock_database(&config.database_path)?;
    let outcome = recovery::restore_snapshot(&config.database_path, &config.backup_dir, snapshot)?;
    println!("restored {}", outcome.snapshot.display());
    println!("previous files moved to {}", outcome.quarantine.display());
    print_security_notice(outcome.key_rotation_required);
    Ok(())
}

/// Sessions are always ended by a restore. Without a readable current file,
/// the restored snapshot may hold credentials revoked after it was taken.
fn print_security_notice(key_rotation_required: bool) {
    println!("all admin sessions and refresh tokens were ended");
    if key_rotation_required {
        println!(
            "WARNING: the current database could not be read, so the admin password must be changed at the next login."
        );
        println!(
            "WARNING: gateway API keys and provider keys may have been deleted, disabled or rotated after the snapshot. Rotate every key."
        );
    }
}

fn recover(config: &Config, force: bool, yes: bool) -> CommandResult {
    if !yes {
        let healthy = config.database_path.exists()
            && recovery::verify_database_file(&config.database_path).is_ok();
        let requests_path = crate::infra::storage::request_log_path_for(&config.database_path)?;
        let requests_healthy = requests_path.exists()
            && recovery::inspect(&requests_path).is_ok_and(|report| report.integrity.is_ok());
        if healthy && requests_healthy && !force {
            println!("database and request logs are healthy; nothing to recover");
            return Ok(());
        }
        if healthy && !force {
            println!(
                "the database is healthy; a damaged request-log file would be moved to quarantine."
            );
            println!("Stop ExoRoute first, then run 'exoroute db recover --yes'.");
            return Ok(());
        }
        println!(
            "Recovery moves the current database files to quarantine and restores the newest verified snapshot."
        );
        println!("Stop ExoRoute first, then run 'exoroute db recover --yes'.");
        return Ok(());
    }
    let _lock = crate::infra::db::lock_database(&config.database_path)?;
    match recovery::recover(&config.database_path, &config.backup_dir, force)? {
        RecoverOutcome::Healthy => {
            println!("database and request logs are healthy; nothing changed")
        }
        RecoverOutcome::RequestLogsReset(quarantine) => {
            println!(
                "request-log file was damaged and moved to {}",
                quarantine.display()
            );
            println!(
                "the database itself is healthy and unchanged; an empty request-log file is created on the next start"
            );
        }
        RecoverOutcome::Restored(outcome) => {
            println!("restored snapshot {}", outcome.snapshot.display());
            println!("damaged files moved to {}", outcome.quarantine.display());
            print_security_notice(outcome.key_rotation_required);
            if let Some(tables) = outcome.salvaged {
                println!(
                    "readable rows from the damaged database (salvaged.sqlite3 in quarantine):"
                );
                print_tables(&tables);
            }
        }
    }
    Ok(())
}

fn salvage(source: Option<&str>, destination: Option<&str>) -> CommandResult {
    let (Some(source), Some(destination)) = (source, destination) else {
        return Err("usage: exoroute db salvage <source> <destination>".into());
    };
    let tables = recovery::salvage(Path::new(source), Path::new(destination))?;
    println!("salvaged into {destination}");
    print_tables(&tables);
    Ok(())
}
