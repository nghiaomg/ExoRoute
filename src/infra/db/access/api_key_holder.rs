//! Key-holder reads shared by the self-service key portal and the MCP
//! endpoint. Each read is bounded and returns only data about the one key it
//! is given. The raw key and its hash never appear in any of these values.

use crate::infra::{
    db::{RequestLogStore, api_keys::api_key_is_expired, keys::request_log_api_key_index_prefix},
    storage::{Database, Record, StorageError, Table},
};
use crate::security::api_key_scope::ApiKeyScope;
use serde_json::{Value, json};

/// Newest requests returned for one key.
pub(crate) const MAX_RECENT_REQUESTS: usize = 64;
/// Per-key index entries examined while looking for recent requests.
pub(crate) const MAX_LOG_SCAN: usize = 512;

/// The key's record when it is enabled and unexpired; `None` otherwise.
pub(crate) async fn active_api_key_record(
    db: &Database,
    key_id: &str,
) -> Result<Option<Record>, StorageError> {
    let key_id = key_id.to_owned();
    db.read(move |transaction| {
        let Some(record) = transaction.get::<Record>(Table::ApiKeys, &key_id)? else {
            return Ok(None);
        };
        if record.boolean("enabled")? && !api_key_is_expired(&record) {
            Ok(Some(record))
        } else {
            Ok(None)
        }
    })
    .await
}

/// The key's public description: identity, limits and spend. The prefix is
/// derived from the key id, so no secret material is included.
pub(crate) fn api_key_holder_json(
    record: &Record,
    spent_cost_micro_usd: u64,
) -> Result<Value, StorageError> {
    let id = record.text("id")?;
    let scope = ApiKeyScope::from_record(record);
    let (allowed_providers, allowed_models) = match &scope {
        Ok(scope) => (
            json!(scope.allowed_provider_ids()),
            json!(scope.stored_model_rules()),
        ),
        Err(_) => (Value::Null, Value::Null),
    };
    Ok(json!({
        "id": id,
        "name": record.text("name")?,
        "prefix": format!("exo_{}", id.chars().take(8).collect::<String>()),
        "enabled": record.boolean("enabled")?,
        "allowed_providers": allowed_providers,
        "allowed_models": allowed_models,
        "created_at": record.text("created_at")?,
        "last_used_at": record.optional_text("last_used_at")?,
        "max_cost_micro_usd": record
            .optional_integer("max_cost_micro_usd")?
            .and_then(|value| u64::try_from(value).ok()),
        "spent_cost_micro_usd": spent_cost_micro_usd,
        "expires_at": record.optional_text("expires_at")?,
    }))
}

/// The key's newest requests as metadata rows, newest first. Read through the
/// per-key secondary index; a stale index entry is skipped rather than trusted.
pub(crate) async fn recent_api_key_requests(
    db: &Database,
    key_id: &str,
) -> Result<Vec<Value>, StorageError> {
    let key_id = key_id.to_owned();
    db.read(move |transaction| {
        let prefix = request_log_api_key_index_prefix(&key_id)?;
        let mut requests = Vec::new();
        // Newest first: walk the per-key index in reverse. The primary
        // row stays authoritative, so a stale index entry is skipped
        // rather than trusted.
        let page = transaction.request_log_index_reverse_page(&prefix, None, MAX_LOG_SCAN)?;
        for (_, id) in page {
            let record = transaction.request_log_record(&id)?.ok_or_else(|| {
                StorageError::Invalid("request log index points to a missing record".to_owned())
            })?;
            if record.optional_text("api_key_id")? != Some(key_id.as_str()) {
                continue;
            }
            requests.push(json!({
                "id": record.text("id")?,
                "timestamp": record.text("created_at")?,
                "model": record.text("model")?,
                "provider": record.optional_text("provider_id")?,
                "status_code": record.integer("status")?,
                "input_tokens": record.optional_integer("input_tokens")?.unwrap_or(0),
                "output_tokens": record.optional_integer("output_tokens")?.unwrap_or(0),
                "cached_tokens": record.optional_integer("cached_tokens")?.unwrap_or(0),
                "latency_ms": record.integer("duration_ms")?,
                "cost_micro_usd": record.optional_integer("cost_micro_usd")?,
            }));
            if requests.len() >= MAX_RECENT_REQUESTS {
                break;
            }
        }
        Ok(requests)
    })
    .await
}
