//! Bounded per-key history of upstream quota readings.
//!
//! One row per key and 15-minute bucket, kept for 14 days. Each write drops
//! the key's expired rows, so the table stays bounded without a sweeper.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::infra::storage::{Database, Field, Record, StorageError, Table, validate_key};

const BUCKET_MINUTES: i64 = 15;
pub(crate) const RETENTION_MINUTES: i64 = 14 * 24 * 60;
const MAX_ROWS_PER_KEY: usize = (RETENTION_MINUTES / BUCKET_MINUTES) as usize + 1;
const MAX_EXPIRED_PER_WRITE: usize = 64;
const MAX_QUOTAS: usize = 16;
const MAX_LABEL_CHARS: usize = 128;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub(crate) struct QuotaReading {
    pub id: String,
    pub label: String,
    pub remaining_percent: f64,
    pub reset_at: Option<i64>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub(crate) struct QuotaHistoryPoint {
    pub minute: i64,
    pub quotas: Vec<QuotaReading>,
}

/// The capped quotas of one usage snapshot.
fn readings(snapshot: &Value) -> Vec<QuotaReading> {
    let Some(quotas) = snapshot.get("quotas").and_then(Value::as_array) else {
        return Vec::new();
    };
    let clipped = |value: &Value, name: &str| -> Option<String> {
        Some(
            value
                .get(name)?
                .as_str()?
                .chars()
                .take(MAX_LABEL_CHARS)
                .collect(),
        )
    };
    quotas
        .iter()
        .filter(|quota| quota.get("uncapped").and_then(Value::as_bool) != Some(true))
        .filter_map(|quota| {
            let remaining = quota.get("remaining_percent")?.as_f64()?;
            remaining.is_finite().then(|| {
                Some(QuotaReading {
                    id: clipped(quota, "id")?,
                    label: clipped(quota, "label")?,
                    remaining_percent: remaining.clamp(0.0, 100.0),
                    reset_at: quota.get("reset_at").and_then(Value::as_i64),
                })
            })?
        })
        .take(MAX_QUOTAS)
        .collect()
}

fn row_key(key_id: &str, minute: i64) -> Result<String, StorageError> {
    if key_id.is_empty() || key_id.contains('/') || minute < 0 {
        return Err(StorageError::Invalid(
            "quota history key is invalid".to_owned(),
        ));
    }
    let key = format!("{key_id}/{minute:020}");
    validate_key(&key)?;
    Ok(key)
}

pub(crate) async fn record(
    db: &Database,
    key_id: &str,
    snapshot: &Value,
    now_minute: i64,
) -> Result<(), StorageError> {
    let quotas = readings(snapshot);
    if quotas.is_empty() {
        return Ok(());
    }
    let text = serde_json::to_string(&quotas)
        .map_err(|_| StorageError::Invalid("quota reading is invalid".to_owned()))?;
    let bucket = now_minute - now_minute.rem_euclid(BUCKET_MINUTES);
    let key = row_key(key_id, bucket)?;
    let prefix = format!("{key_id}/");
    let oldest_kept = row_key(key_id, (now_minute - RETENTION_MINUTES).max(0))?;
    let key_id = key_id.to_owned();
    db.write_untracked(move |transaction| {
        // A key deleted while its reading was in flight gets no history back.
        if transaction
            .get::<Record>(Table::ProviderApiKeys, &key_id)?
            .is_none()
        {
            return Ok(());
        }
        let expired = transaction.scan_prefix::<Record>(
            Table::QuotaHistory,
            &prefix,
            MAX_EXPIRED_PER_WRITE,
        )?;
        for (stale, _) in expired
            .into_iter()
            .take_while(|(row, _)| *row < oldest_kept)
        {
            transaction.delete(Table::QuotaHistory, &stale)?;
        }
        let row = Record::new()
            .with("minute", Field::I64(bucket))
            .with("quotas", Field::Text(text.clone()));
        transaction.put(Table::QuotaHistory, &key, &row)
    })
    .await
}

/// The readings of one key since `since_minute`, oldest first.
pub(crate) async fn load(
    db: &Database,
    key_id: &str,
    since_minute: i64,
) -> Result<Vec<QuotaHistoryPoint>, StorageError> {
    let prefix = format!("{key_id}/");
    let since = since_minute.max(0);
    db.read(move |transaction| {
        let mut points = Vec::new();
        for (_, row) in
            transaction.scan_prefix::<Record>(Table::QuotaHistory, &prefix, MAX_ROWS_PER_KEY)?
        {
            let minute = row.integer("minute")?;
            if minute < since {
                continue;
            }
            let quotas = serde_json::from_str(row.text("quotas")?)
                .map_err(|_| StorageError::Invalid("quota history row is invalid".to_owned()))?;
            points.push(QuotaHistoryPoint { minute, quotas });
        }
        Ok(points)
    })
    .await
}

#[cfg(test)]
mod tests;
