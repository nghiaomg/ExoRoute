//! The bounded upstream attempt history of one request-log row.
//!
//! Attempts of one client request share a row, so a later attempt replaces the
//! earlier outcome. This keeps each replaced outcome in the row's
//! `attempt_log`. A row that never failed over stores no log.

use crate::infra::storage::{Field, Record, StorageError};
use serde::{Deserialize, Serialize};

const MAX_ATTEMPTS: usize = 16;
const MAX_ATTEMPT_ERROR_CHARS: usize = 256;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub(crate) struct AttemptEntry {
    pub provider_id: Option<String>,
    pub provider_credential_id: Option<String>,
    pub model: String,
    pub upstream_protocol: String,
    pub status: i64,
    /// Milliseconds from the start of the client request to this outcome.
    pub at_ms: i64,
    pub error: Option<String>,
}

pub(crate) fn attempt_log(record: &Record) -> Result<Vec<AttemptEntry>, StorageError> {
    match record.optional_text("attempt_log")? {
        Some(text) => serde_json::from_str(text)
            .map_err(|_| StorageError::Invalid("request attempt log is invalid".to_owned())),
        None => Ok(Vec::new()),
    }
}

/// The attempt a row describes, or `None` for a row that reached no upstream.
fn entry_of(record: &Record) -> Result<Option<AttemptEntry>, StorageError> {
    let Some(upstream_protocol) = record.optional_text("upstream_protocol")? else {
        return Ok(None);
    };
    Ok(Some(AttemptEntry {
        provider_id: record.optional_text("provider_id")?.map(str::to_owned),
        provider_credential_id: record
            .optional_text("provider_credential_id")?
            .map(str::to_owned),
        model: record.text("model")?.to_owned(),
        upstream_protocol: upstream_protocol.to_owned(),
        status: record.integer("status")?,
        at_ms: record.integer("duration_ms")?,
        error: record
            .optional_text("error")?
            .map(|error| error.chars().take(MAX_ATTEMPT_ERROR_CHARS).collect()),
    }))
}

/// Writes the history of `existing` plus `updated` into `updated`.
/// `records_attempt` is false for a summary of attempts already recorded.
pub(super) fn carry_attempts(
    existing: &Record,
    updated: &mut Record,
    records_attempt: bool,
) -> Result<(), StorageError> {
    let mut entries = attempt_log(existing)?;
    if entries.is_empty() {
        entries.extend(entry_of(existing)?);
    }
    if records_attempt {
        entries.extend(entry_of(updated)?);
    }
    if entries.is_empty() {
        return Ok(());
    }
    // The first attempt explains why the request failed over, so trimming
    // drops the second oldest.
    while entries.len() > MAX_ATTEMPTS {
        entries.remove(1);
    }
    let text = serde_json::to_string(&entries)
        .map_err(|_| StorageError::Invalid("request attempt log is invalid".to_owned()))?;
    updated.insert("attempt_log", Field::Text(text));
    Ok(())
}
