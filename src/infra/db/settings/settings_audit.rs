//! Bounded history of settings saves and resets.
//!
//! An entry is written in the same write transaction as the change it describes,
//! so the history never lists a change that was not committed. Entries are keyed by
//! a zero-padded sequence number, which keeps reverse range reads newest first. Only
//! the newest `SETTINGS_AUDIT_RETENTION` entries are kept, and each write removes at
//! most the one entry it pushes out.

use super::clock::utc_timestamp_now;
use crate::infra::storage::{Database, Field, ReadTxn, Record, StorageError, Table, WriteTxn};
use serde::{Deserialize, Serialize};

const SEQUENCE_KEY: &str = "settings_audit_sequence";
/// Newest entries kept. A write past this count deletes the entry that falls out.
pub const SETTINGS_AUDIT_RETENTION: i64 = 500;
/// Upper bound on the entries one read returns.
pub const MAX_SETTINGS_AUDIT_PAGE: usize = 100;

#[derive(Clone, Copy, Debug)]
pub enum SettingsScope {
    Operational,
    OutputStyles,
    GatewayResourceLimits,
}

impl SettingsScope {
    fn as_str(self) -> &'static str {
        match self {
            Self::Operational => "operational",
            Self::OutputStyles => "output_styles",
            Self::GatewayResourceLimits => "gateway_resource_limits",
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub enum SettingsAction {
    Save,
    Reset,
}

impl SettingsAction {
    fn as_str(self) -> &'static str {
        match self {
            Self::Save => "save",
            Self::Reset => "reset",
        }
    }
}

/// One field that differs between the stored record before and after a change.
/// Values are display strings. A missing value is `None`, so a field that was
/// added or removed is distinguishable from one set to an empty string.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct FieldChange {
    pub field: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct SettingsAuditEntry {
    pub sequence: i64,
    pub at: String,
    pub scope: String,
    pub action: String,
    pub revision: Option<i64>,
    pub changes: Vec<FieldChange>,
}

/// Fields that change on every write without the user changing a setting.
const IGNORED_FIELDS: &[&str] = &["revision"];

/// Fields of `after` whose value differs from `before`, in name order.
pub(crate) fn changed_fields(before: &Record, after: &Record) -> Vec<FieldChange> {
    let names = before.fields.keys().chain(after.fields.keys());
    let mut changes = Vec::new();
    let mut seen = std::collections::BTreeSet::new();
    for name in names {
        if IGNORED_FIELDS.contains(&name.as_str()) || !seen.insert(name.as_str()) {
            continue;
        }
        let old = before.fields.get(name);
        let new = after.fields.get(name);
        if old != new {
            changes.push(FieldChange {
                field: name.clone(),
                before: old.and_then(display_value),
                after: new.and_then(display_value),
            });
        }
    }
    changes
}

fn display_value(value: &Field) -> Option<String> {
    match value {
        Field::Null => None,
        Field::Bool(value) => Some(value.to_string()),
        Field::I64(value) => Some(value.to_string()),
        Field::Text(value) => Some(value.clone()),
        Field::Bytes(value) => Some(format!("{} bytes", value.len())),
    }
}

/// Appends one entry describing `changes`. Nothing is written when `changes` is
/// empty, so a save that changed no value does not clutter the history.
pub(crate) fn append_entry(
    transaction: &mut WriteTxn<'_, '_>,
    scope: SettingsScope,
    action: SettingsAction,
    revision: Option<i64>,
    changes: &[FieldChange],
) -> Result<(), StorageError> {
    if changes.is_empty() {
        return Ok(());
    }
    let sequence = transaction
        .get::<i64>(Table::Meta, SEQUENCE_KEY)?
        .unwrap_or(0)
        .checked_add(1)
        .ok_or_else(|| StorageError::Invalid("settings audit sequence is exhausted".to_owned()))?;
    let changes_json = serde_json::to_string(changes)
        .map_err(|error| StorageError::Invalid(format!("settings audit encoding: {error}")))?;
    let record = Record::new()
        .with("sequence", Field::I64(sequence))
        .with("at", Field::Text(utc_timestamp_now()?))
        .with("scope", Field::Text(scope.as_str().to_owned()))
        .with("action", Field::Text(action.as_str().to_owned()))
        .with("revision", revision.map_or(Field::Null, Field::I64))
        .with("changes", Field::Text(changes_json));
    transaction.put(Table::SettingsAudit, &entry_key(sequence), &record)?;
    transaction.put(Table::Meta, SEQUENCE_KEY, &sequence)?;
    if sequence > SETTINGS_AUDIT_RETENTION {
        transaction.delete(
            Table::SettingsAudit,
            &entry_key(sequence - SETTINGS_AUDIT_RETENTION),
        )?;
    }
    Ok(())
}

fn entry_key(sequence: i64) -> String {
    format!("{sequence:020}")
}

/// Entries newest first. `before` continues a page: it returns entries whose
/// sequence is lower than the given one.
pub async fn list_settings_audit(
    database: &Database,
    before: Option<i64>,
    limit: usize,
) -> Result<Vec<SettingsAuditEntry>, StorageError> {
    let limit = limit.clamp(1, MAX_SETTINGS_AUDIT_PAGE);
    let after = before.map(entry_key);
    database
        .read(move |transaction| read_page(transaction, after.as_deref(), limit))
        .await
}

fn read_page(
    transaction: &ReadTxn<'_, '_>,
    after: Option<&str>,
    limit: usize,
) -> Result<Vec<SettingsAuditEntry>, StorageError> {
    transaction
        .scan_prefix_reverse_after::<Record>(Table::SettingsAudit, "", after, limit)?
        .into_iter()
        .map(|(_, record)| entry_from_record(&record))
        .collect()
}

fn entry_from_record(record: &Record) -> Result<SettingsAuditEntry, StorageError> {
    let changes = serde_json::from_str::<Vec<FieldChange>>(record.text("changes")?)
        .map_err(|_| StorageError::Invalid("settings audit entry is malformed".to_owned()))?;
    let revision = match record.field("revision") {
        Some(Field::I64(revision)) => Some(*revision),
        _ => None,
    };
    Ok(SettingsAuditEntry {
        sequence: record.integer("sequence")?,
        at: record.text("at")?.to_owned(),
        scope: record.text("scope")?.to_owned(),
        action: record.text("action")?.to_owned(),
        revision,
        changes,
    })
}
