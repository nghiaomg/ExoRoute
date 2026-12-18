//! Operational-settings persistence with revision compare-and-swap.
//!
//! Concurrent dashboard writers pass the revision they read; a mismatch
//! returns `None` so the caller can reload instead of silently overwriting.
//! Loading also migrates the two timeouts tightened after v0.1.3: values that
//! an older build could legally store are clamped to the current ceiling,
//! reported, and written back so every later open stays clean.

use super::SINGLETON_KEY;
use crate::{
    config::OperationalSettings,
    infra::{
        db::OperationalSettingsRecord,
        storage::{Database, Field, Record, StorageError, Table},
    },
};

/// A persisted timeout an older build could store but this build cannot use.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct LegacyTimeoutClamp {
    field: &'static str,
    previous_ms: u128,
    clamped_ms: u128,
}

/// Clamp a persisted timeout only when it sits in the range older builds
/// accepted but current bounds reject. Larger values are not migrated: they
/// are corrupt data and must still fail validation.
fn clamp_legacy_timeout(
    record: &mut Record,
    field: &'static str,
    current_max: u128,
    legacy_max: u128,
) -> Option<LegacyTimeoutClamp> {
    let stored = record.optional_integer(field).ok().flatten()?;
    let previous_ms = u128::from(u64::try_from(stored).ok()?);
    if previous_ms <= current_max || previous_ms > legacy_max {
        return None;
    }
    record.insert(field, Field::I64(i64::try_from(current_max).ok()?));
    Some(LegacyTimeoutClamp {
        field,
        previous_ms,
        clamped_ms: current_max,
    })
}

fn migrate_legacy_timeouts(record: &Record) -> (Record, Vec<LegacyTimeoutClamp>) {
    let mut migrated = record.clone();
    let mut changes = Vec::new();
    for (field, current_max, legacy_max) in [
        (
            "request_timeout_ms",
            OperationalSettings::MAX_REQUEST_TIMEOUT_MS,
            OperationalSettings::LEGACY_MAX_REQUEST_TIMEOUT_MS,
        ),
        (
            "stream_idle_timeout_ms",
            OperationalSettings::MAX_STREAM_IDLE_TIMEOUT_MS,
            OperationalSettings::LEGACY_MAX_STREAM_IDLE_TIMEOUT_MS,
        ),
    ] {
        if let Some(change) = clamp_legacy_timeout(&mut migrated, field, current_max, legacy_max) {
            changes.push(change);
        }
    }
    (migrated, changes)
}

pub async fn load_operational_settings(
    database: &Database,
) -> Result<OperationalSettingsRecord, StorageError> {
    let record = database
        .read(|transaction| transaction.get::<Record>(Table::OperationalSettings, SINGLETON_KEY))
        .await?
        .ok_or_else(|| {
            StorageError::Invalid("operational settings record is missing".to_owned())
        })?;

    match super::settings_records::operational_settings_from_record(&record) {
        Ok(settings) => Ok(settings),
        Err(original_error) => {
            let (migrated, changes) = migrate_legacy_timeouts(&record);
            if changes.is_empty() {
                return Err(original_error);
            }
            // Never publish a migration that is still invalid: a record with
            // another corrupt field keeps its original, specific error.
            let settings = super::settings_records::operational_settings_from_record(&migrated)?;
            let persisted = database
                .write(move |transaction| {
                    let current = transaction
                        .get::<Record>(Table::OperationalSettings, SINGLETON_KEY)?
                        .ok_or_else(|| {
                            StorageError::Invalid(
                                "operational settings record is missing".to_owned(),
                            )
                        })?;
                    if current != record {
                        return Ok(false);
                    }
                    transaction.put(Table::OperationalSettings, SINGLETON_KEY, &migrated)?;
                    Ok(true)
                })
                .await?;
            for change in &changes {
                tracing::warn!(
                    field = change.field,
                    previous_ms = change.previous_ms,
                    clamped_ms = change.clamped_ms,
                    persisted,
                    "clamped legacy operational timeout to the current limit"
                );
            }
            Ok(settings)
        }
    }
}

pub async fn save_operational_settings(
    database: &Database,
    settings: OperationalSettings,
    expected_revision: i64,
    overridden: bool,
) -> Result<Option<i64>, StorageError> {
    settings
        .validate()
        .map_err(|message| StorageError::Invalid(message.to_owned()))?;
    let settings_record =
        super::settings_records::operational_settings_record(settings, 0, overridden)?;
    database
        .write(move |transaction| {
            let current = transaction
                .get::<Record>(Table::OperationalSettings, SINGLETON_KEY)?
                .ok_or_else(|| {
                    StorageError::Invalid("operational settings record is missing".to_owned())
                })?;
            let current_revision = current.integer("revision")?;
            if current_revision != expected_revision {
                return Ok(None);
            }
            let next_revision = current_revision.checked_add(1).ok_or_else(|| {
                StorageError::Invalid("operational settings revision is exhausted".to_owned())
            })?;
            let mut updated = settings_record.clone();
            updated.insert("revision", Field::I64(next_revision));
            transaction.put(Table::OperationalSettings, SINGLETON_KEY, &updated)?;
            Ok(Some(next_revision))
        })
        .await
}
