//! Stream-run record storage: creation with retention, event journal
//! append/replay reads, completion, and bounded cleanup helpers.

use crate::{
    config::UpstreamSettings,
    infra::db::{
        add_stream_retained_bytes, deduct_stream_retained_bytes,
        fields::{stream_event_fields as ef, stream_run_fields as sf},
        set_stream_retained_bytes,
        stream_store::{StreamRunStore, StreamRunStoreMut},
    },
    infra::storage::{Database, Field, Record, StorageError, WriteTxn},
    infra::telemetry::RequestAnalytics,
};
use bytes::Bytes;
use std::{sync::Arc, time::Duration};
// ---------------------------------------------------------------------------
// Replay reads and key helpers
// ---------------------------------------------------------------------------

pub(in crate::gateway) async fn read_events_with_page_size(
    db: &Database,
    run_id: &str,
    after: i64,
    upstream: UpstreamSettings,
) -> Result<Vec<(i64, Vec<u8>)>, StorageError> {
    if after < 0 {
        return Err(StorageError::Invalid(
            "stream event cursor is invalid".to_owned(),
        ));
    }
    let run_id = run_id.to_owned();
    let cursor = stream_event_key(&run_id, after)?;
    db.read(move |transaction| {
        let rows = transaction.stream_events_after(
            &run_id,
            Some(&cursor),
            upstream.continuity_resume_page_size,
        )?;
        rows.into_iter()
            .map(|(_, record)| {
                Ok((
                    record.integer(ef::SEQUENCE)?,
                    record.bytes(ef::PAYLOAD)?.to_vec(),
                ))
            })
            .collect()
    })
    .await
}

pub(in crate::gateway) fn stream_event_key(
    run_id: &str,
    sequence: i64,
) -> Result<String, StorageError> {
    crate::infra::db::stream_store::stream_event_key(run_id, sequence)
}

pub(in crate::gateway) fn stream_run_api_key_index_key(
    api_key_id: &str,
    run_id: &str,
) -> Result<String, StorageError> {
    let key = format!("{api_key_id}/{run_id}");
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}

/// Deletes one run and all of its derived rows, keeping the retained-byte
/// counter in sync with the removed primary row.
pub(in crate::gateway) fn remove_stream_run(
    transaction: &mut WriteTxn<'_, '_>,
    id: &str,
    run: &Record,
) -> Result<(), StorageError> {
    transaction.delete_stream_run(id)?;
    transaction.delete_stream_events_prefix(id)?;
    let api_key_id = run.text(sf::API_KEY_ID)?;
    transaction.delete_stream_run_api_key_index(&stream_run_api_key_index_key(api_key_id, id)?)?;
    let retained = run
        .optional_integer(sf::RETAINED_BYTES)?
        .unwrap_or(0)
        .max(0);
    deduct_stream_retained_bytes(transaction, retained)?;
    Ok(())
}

pub(in crate::gateway) fn truncate_error(value: &str, max_bytes: usize) -> String {
    if value.len() <= max_bytes {
        return value.to_owned();
    }
    let mut end = max_bytes;
    while !value.is_char_boundary(end) {
        end -= 1;
    }
    value[..end].to_owned()
}
