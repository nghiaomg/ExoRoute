//! Startup reconciliation of the lifetime spend counter on gateway API keys.
//!
//! The budget gate enforces against a durable lifetime counter stored on the
//! key record. Keys created before that counter existed have no value; this
//! pass walks every key once at startup, sums the `cost_micro_usd` of its
//! retained request-log rows through the per-key index, and stamps the
//! counter plus the reconciled flag in the same write. The walk is paged by
//! cursor over the created index and bounded per key, so a large key set
//! converges over successive startups instead of blocking boot. Keys whose
//! history exceeds the per-key bound are stamped with the scanned total and
//! flagged truncated: the gate then refuses them (fail-closed) rather than
//! trusting an undercount.

use crate::infra::db::RequestLogStore;
use crate::infra::db::fields::api_key_fields as f;
use crate::infra::storage::{Database, Field, Record, StorageError, Table};

const BACKFILL_PAGE_KEYS: usize = 256;
const BACKFILL_SCAN_PER_KEY: usize = 10_000;
const BACKFILL_SCAN_PAGE: usize = 512;

/// Reconciles every not-yet-reconciled key. Idempotent: a reconciled key is
/// skipped, so a restart after a partial pass resumes where it left off.
pub async fn reconcile_api_key_lifetime_spend(database: &Database) -> Result<(), StorageError> {
    let mut after: Option<String> = None;
    loop {
        let page = database
            .read({
                let after = after.clone();
                move |transaction| {
                    transaction.scan_prefix_after::<String>(
                        Table::ApiKeyIndex,
                        "created/",
                        after.as_deref(),
                        BACKFILL_PAGE_KEYS,
                    )
                }
            })
            .await?;
        if page.is_empty() {
            return Ok(());
        }
        let page_len = page.len();
        for (index_key, key_id) in &page {
            after = Some(index_key.clone());
            reconcile_one_key(database, key_id).await?;
        }
        if page_len < BACKFILL_PAGE_KEYS {
            return Ok(());
        }
    }
}

async fn reconcile_one_key(database: &Database, key_id: &str) -> Result<(), StorageError> {
    let key_id_owned = key_id.to_owned();
    let already = database
        .read({
            let key_id = key_id_owned.clone();
            move |transaction| {
                Ok(transaction
                    .get::<Record>(Table::ApiKeys, &key_id)?
                    .map(|record| {
                        matches!(
                            record.field(f::SPENT_COST_RECONCILED),
                            Some(Field::Bool(true))
                        )
                    })
                    .unwrap_or(false))
            }
        })
        .await?;
    if already {
        return Ok(());
    }
    let prefix = crate::infra::db::request_log_api_key_index_prefix(key_id)?;
    let (total, truncated) = database
        .read({
            let prefix = prefix.clone();
            let key_id = key_id_owned.clone();
            move |transaction| {
                let mut scanned = 0usize;
                let mut total: u64 = 0;
                let mut cursor: Option<String> = None;
                let mut truncated = false;
                loop {
                    if scanned >= BACKFILL_SCAN_PER_KEY {
                        truncated = true;
                        break;
                    }
                    let limit = (BACKFILL_SCAN_PER_KEY - scanned).min(BACKFILL_SCAN_PAGE);
                    let rows =
                        transaction.request_log_index_page(&prefix, cursor.as_deref(), limit)?;
                    if rows.is_empty() {
                        break;
                    }
                    let page_len = rows.len();
                    for (index_key, log_id) in rows {
                        scanned = scanned.saturating_add(1);
                        cursor = Some(index_key);
                        let Some(record) = transaction.request_log_record(&log_id)? else {
                            continue;
                        };
                        if record.optional_text("api_key_id")? != Some(key_id.as_str()) {
                            continue;
                        }
                        if let Ok(Some(cost)) = record.optional_integer("cost_micro_usd")
                            && cost > 0
                        {
                            total = total.saturating_add(cost as u64);
                        }
                    }
                    if page_len < limit {
                        break;
                    }
                }
                Ok((total, truncated))
            }
        })
        .await?;
    let key_id_owned2 = key_id_owned.clone();
    database
        .write(move |transaction| {
            let Some(mut record) = transaction.get::<Record>(Table::ApiKeys, &key_id_owned2)?
            else {
                return Ok(());
            };
            if matches!(
                record.field(f::SPENT_COST_RECONCILED),
                Some(Field::Bool(true))
            ) {
                // Reconciliation already landed (a concurrent pass or the
                // startup walk re-entered after a crash); never overwrite a
                // reconciled counter with a stale page sum.
                return Ok(());
            }
            let capped = i64::try_from(total.min(i64::MAX as u64)).unwrap_or(i64::MAX);
            record.insert(f::SPENT_COST_LIFETIME_MICRO_USD, Field::I64(capped));
            // Truncated history means the sum understates true spend, so the
            // key is left unreconciled: the gate fails closed for capped
            // keys instead of trusting an undercount.
            record.insert(f::SPENT_COST_RECONCILED, Field::Bool(!truncated));
            if !truncated {
                // The re-derived total now covers every retained cost row,
                // including any whose earlier in-flight commit failed, so the
                // fail-closed marker is cleared in the same write.
                record.insert(f::SPENT_COST_COMMIT_FAILED, Field::Bool(false));
            }
            transaction.put(Table::ApiKeys, &key_id_owned2, &record)
        })
        .await
}
