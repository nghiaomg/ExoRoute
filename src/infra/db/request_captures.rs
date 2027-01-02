//! Captured request and reply bodies, already encrypted by the caller. The
//! index is ordered by creation time so pruning never reads the bodies.

use crate::infra::storage::{Database, Field, Record, StorageError, Table, WriteTxn};

pub(crate) const MAX_CAPTURES: usize = 200;
pub(crate) const RETENTION_SECONDS: i64 = 7 * 24 * 3600;

pub(crate) struct StoredCapture {
    pub id: String,
    pub created_at: i64,
    pub protocol: String,
    pub request: Vec<u8>,
    pub response: Vec<u8>,
    pub request_truncated: bool,
    pub response_truncated: bool,
}

fn index_key(created_at: i64, id: &str) -> String {
    format!("{:012}/{id}", created_at.max(0))
}

fn remove(transaction: &mut WriteTxn<'_, '_>, id: &str) -> Result<bool, StorageError> {
    let Some(record) = transaction.get::<Record>(Table::RequestCaptures, id)? else {
        return Ok(false);
    };
    let key = index_key(record.integer("created_at")?, id);
    transaction.delete(Table::RequestCaptureIndex, &key)?;
    transaction.delete(Table::RequestCaptures, id)
}

/// Drops expired captures, then the oldest ones beyond `keep`.
fn trim(transaction: &mut WriteTxn<'_, '_>, now: i64, keep: usize) -> Result<(), StorageError> {
    let index =
        transaction.scan_prefix::<String>(Table::RequestCaptureIndex, "", MAX_CAPTURES + 1)?;
    let cutoff = index_key(now - RETENTION_SECONDS, "");
    let surplus = index.len().saturating_sub(keep);
    for (position, (key, id)) in index.into_iter().enumerate() {
        if position < surplus || key < cutoff {
            transaction.delete(Table::RequestCaptureIndex, &key)?;
            transaction.delete(Table::RequestCaptures, &id)?;
        }
    }
    Ok(())
}

pub(crate) async fn save(db: &Database, capture: StoredCapture) -> Result<(), StorageError> {
    db.write(move |transaction| {
        remove(transaction, &capture.id)?;
        trim(transaction, capture.created_at, MAX_CAPTURES - 1)?;
        let record = Record::new()
            .with("created_at", Field::I64(capture.created_at))
            .with("protocol", Field::Text(capture.protocol.clone()))
            .with("request", Field::Bytes(capture.request.clone()))
            .with("response", Field::Bytes(capture.response.clone()))
            .with("request_truncated", Field::Bool(capture.request_truncated))
            .with(
                "response_truncated",
                Field::Bool(capture.response_truncated),
            );
        transaction.put(Table::RequestCaptures, &capture.id, &record)?;
        transaction.put(
            Table::RequestCaptureIndex,
            &index_key(capture.created_at, &capture.id),
            &capture.id,
        )
    })
    .await
}

/// An expired capture reads as absent even before it is pruned.
pub(crate) async fn load(
    db: &Database,
    id: &str,
    now: i64,
) -> Result<Option<StoredCapture>, StorageError> {
    let id = id.to_owned();
    db.read(move |transaction| {
        let Some(record) = transaction.get::<Record>(Table::RequestCaptures, &id)? else {
            return Ok(None);
        };
        let created_at = record.integer("created_at")?;
        if created_at <= now - RETENTION_SECONDS {
            return Ok(None);
        }
        Ok(Some(StoredCapture {
            id: id.clone(),
            created_at,
            protocol: record.text("protocol")?.to_owned(),
            request: record.bytes("request")?.to_vec(),
            response: record.bytes("response")?.to_vec(),
            request_truncated: record.boolean("request_truncated")?,
            response_truncated: record.boolean("response_truncated")?,
        }))
    })
    .await
}

pub(crate) async fn delete(db: &Database, id: &str) -> Result<bool, StorageError> {
    let id = id.to_owned();
    db.write(move |transaction| remove(transaction, &id)).await
}

pub(crate) async fn delete_all(db: &Database) -> Result<(), StorageError> {
    db.write(|transaction| trim(transaction, i64::MAX / 2, 0))
        .await
}

pub(crate) async fn prune(db: &Database, now: i64) -> Result<(), StorageError> {
    db.write(move |transaction| trim(transaction, now, MAX_CAPTURES))
        .await
}
