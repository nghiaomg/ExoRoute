//! Persisting account updates and reauthentication state for Antigravity credentials.

use super::*;
use crate::infra::db::ProviderDeletionApiKeyStore;
use crate::infra::db::stores::{ProviderKeyStoreMut, ProviderReadStore, ProviderStoreMut};
use crate::infra::storage::Record;
use crate::infra::storage::WriteTxn;

pub(in crate::provider_adapters) async fn save_account(
    state: &AdapterServices,
    provider_id: &str,
    account: AntigravityAccount,
) -> Result<(), String> {
    validate_account(&account)?;
    let account_identity = account
        .email
        .as_deref()
        .and_then(normalize_account_identity);
    let serialized = serde_json::to_string(&account)
        .map_err(|_| "could not encode the Antigravity account credentials".to_owned())?;
    let key_id = uuid::Uuid::new_v4().to_string();
    let encrypted = security::encrypt_secret(
        state.config.master_key.as_ref(),
        &crate::security::SecretContext::oauth_account(&key_id),
        &serialized,
    )
    .map_err(|_| "could not encrypt the Antigravity account credentials".to_owned())?
    .ok_or_else(|| "Antigravity returned empty account credentials".to_owned())?;
    let created_at = crate::infra::db::utc_timestamp_now()
        .map_err(|_| "could not save the Antigravity account".to_owned())?;
    let display_name = account.display_name();
    let mut record = crate::infra::db::providers::provider_api_key_record(
        crate::infra::db::providers::ProviderApiKeyRecordData {
            id: &key_id,
            provider_id,
            name: &display_name,
            secret: &encrypted,
            last_error: None,
            last_test_passed: true,
            last_test_state: "completed",
            last_test_status: Some(200),
            tested_at: &created_at,
            created_at: &created_at,
        },
    );
    record.insert("credential_type", Field::Text("oauth".to_owned()));
    if let Some(identity) = account_identity.as_deref() {
        record.insert("oauth_account_identity", Field::Text(identity.to_owned()));
    }
    let provider_id_owned = provider_id.to_owned();
    let master_key = state.config.master_key;
    let serialized_update = serialized.clone();
    state
        .db
        .write(move |transaction| {
            let mut provider = transaction
                .provider_record(&provider_id_owned)?
                .ok_or(StorageError::NotFound)?;
            crate::infra::db::providers::ensure_provider_not_deleting(&provider)?;
            let current_count = provider.integer("api_key_count")?;

            let mut matching = Vec::new();
            if let Some(identity) = account_identity.as_deref() {
                let indexed_ids = transaction.provider_key_ids_by_identity(
                    &provider_id_owned,
                    identity,
                    IDENTITY_MATCH_LIMIT,
                )?;
                for key_id in indexed_ids {
                    let Some(existing) = transaction.provider_api_key(&key_id)? else {
                        continue;
                    };
                    if is_identity_match(&existing, &provider_id_owned, identity)? {
                        matching.push(existing);
                    }
                }
                if matching.is_empty() {
                    matching = paged_identity_matches(transaction, &provider_id_owned, identity)?;
                }
            }

            if !matching.is_empty() {
                let mut existing = matching.remove(0);
                let existing_id = existing.text("id")?.to_owned();
                let mut removed_duplicates = 0_i64;
                let mut removed_invalid = 0_i64;
                for duplicate in matching {
                    let duplicate_id = duplicate.text("id")?.to_owned();
                    let (all_index, created_index, _) =
                        crate::infra::db::providers::provider_api_key_index_keys(&duplicate)?;
                    ProviderDeletionApiKeyStore::delete_provider_api_key_row(
                        transaction,
                        &duplicate_id,
                    )?;
                    transaction.delete_provider_api_key_index_row(&all_index)?;
                    transaction.delete_provider_api_key_created_row(&created_index)?;
                    if let Some(identity_index) =
                        crate::infra::db::providers::provider_api_key_identity_index_key(
                            &duplicate,
                        )?
                    {
                        transaction.delete_provider_api_key_index_row(&identity_index)?;
                    }
                    if duplicate.boolean("enabled")? && !duplicate.boolean("invalid")? {
                        let available = crate::infra::db::provider_api_key_index_key(
                            &provider_id_owned,
                            &duplicate_id,
                            true,
                        )?;
                        transaction.delete_provider_api_key_availability_row(&available)?;
                    }
                    transaction.delete_provider_usage_meters_prefix(&duplicate_id)?;
                    removed_duplicates = removed_duplicates.saturating_add(1);
                    if duplicate.boolean("invalid")? {
                        removed_invalid = removed_invalid.saturating_add(1);
                    }
                }

                let was_invalid = existing.boolean("invalid")?;
                existing.insert("name", Field::Text(record.text("name")?.to_owned()));
                existing.insert(
                    "secret",
                    Field::Bytes(
                        crate::security::encrypt_for_storage(
                            master_key.as_ref(),
                            &crate::security::SecretContext::oauth_account(&existing_id),
                            &serialized_update,
                        )
                        .map_err(StorageError::Invalid)?,
                    ),
                );
                existing.insert("credential_type", Field::Text("oauth".to_owned()));
                existing.insert("invalid", Field::Bool(false));
                existing.insert("last_error", Field::Null);
                existing.insert("last_test_passed", Field::Bool(true));
                existing.insert("last_test_status", Field::I64(200));
                existing.insert("last_tested_at", Field::Text(created_at.clone()));
                if let Some(identity) = account_identity.as_deref() {
                    existing.insert("oauth_account_identity", Field::Text(identity.to_owned()));
                }
                transaction.put_provider_api_key(&existing_id, &existing)?;
                if existing.boolean("enabled")? {
                    transaction.put_provider_api_key_index(
                        true,
                        &provider_id_owned,
                        &existing_id,
                    )?;
                }
                if let Some(identity) = account_identity.as_deref() {
                    transaction.put_provider_api_key_identity_index(
                        &provider_id_owned,
                        identity,
                        &existing_id,
                    )?;
                }
                provider.insert(
                    "api_key_count",
                    Field::I64(current_count.saturating_sub(removed_duplicates)),
                );
                let invalid_count = provider
                    .integer("invalid_api_key_count")?
                    .saturating_sub(removed_invalid)
                    .saturating_sub(i64::from(was_invalid));
                provider.insert("invalid_api_key_count", Field::I64(invalid_count.max(0)));
                transaction.put_provider(&provider_id_owned, &provider)?;
                return Ok(());
            }
            /*
             * The legacy fallback above scans the provider's created index only
             * when no identity index exists yet. New and reconnected accounts
             * always receive the bounded identity index below.
             */

            let count = current_count.checked_add(1).ok_or_else(|| {
                StorageError::Invalid("provider API key count overflowed".to_owned())
            })?;
            provider.insert("api_key_count", Field::I64(count));
            transaction.put_provider(&provider_id_owned, &provider)?;
            crate::infra::db::providers::store_provider_api_key(transaction, &record)
        })
        .await
        .map_err(|_| "could not save the Antigravity account".to_owned())
}

fn normalize_account_identity(value: &str) -> Option<String> {
    let normalized = value.trim().to_lowercase();
    if normalized.is_empty()
        || normalized.len() > 512
        || normalized.bytes().any(|byte| byte.is_ascii_control())
    {
        None
    } else {
        Some(normalized)
    }
}

const IDENTITY_MATCH_LIMIT: usize = 64;
const LEGACY_SCAN_PAGE: usize = 256;

fn is_identity_match(
    existing: &Record,
    provider_id: &str,
    identity: &str,
) -> Result<bool, StorageError> {
    Ok(existing.text("provider_id")? == provider_id
        && existing.optional_text("credential_type")? == Some("oauth")
        && record_account_identity(existing)?.is_some_and(|value| value == identity))
}

/// Rows written before the identity index existed are found by a cursor walk
/// over the provider's created index, one page at a time, and the walk stops
/// once `IDENTITY_MATCH_LIMIT` matches are collected.
fn paged_identity_matches(
    transaction: &WriteTxn<'_, '_>,
    provider_id: &str,
    identity: &str,
) -> Result<Vec<Record>, StorageError> {
    let mut matches = Vec::new();
    let mut after: Option<String> = None;
    loop {
        let page =
            transaction.provider_keys_after(provider_id, after.as_deref(), LEGACY_SCAN_PAGE)?;
        let Some((last_index, _)) = page.last().cloned() else {
            break;
        };
        for (_, key_id) in &page {
            let Some(existing) = transaction.provider_api_key(key_id)? else {
                continue;
            };
            if is_identity_match(&existing, provider_id, identity)? {
                matches.push(existing);
                if matches.len() >= IDENTITY_MATCH_LIMIT {
                    return Ok(matches);
                }
            }
        }
        if page.len() < LEGACY_SCAN_PAGE {
            break;
        }
        after = Some(last_index);
    }
    Ok(matches)
}

fn record_account_identity(record: &Record) -> Result<Option<String>, StorageError> {
    if record.optional_text("credential_type")? != Some("oauth") {
        return Ok(None);
    }
    let identity = match record.optional_text("oauth_account_identity")? {
        Some(identity) => Some(identity),
        None => record.optional_text("name")?,
    };
    Ok(identity.and_then(normalize_account_identity))
}

pub(super) async fn persist_account_update(
    state: &AdapterServices,
    credential_id: &str,
    account: &AntigravityAccount,
) -> Result<(), String> {
    let serialized = serde_json::to_string(account)
        .map_err(|_| "could not encode refreshed Antigravity credentials".to_owned())?;
    let encrypted = security::encrypt_secret(
        state.config.master_key.as_ref(),
        &crate::security::SecretContext::oauth_account(credential_id),
        &serialized,
    )
    .map_err(|_| "could not encrypt refreshed Antigravity credentials".to_owned())?
    .ok_or_else(|| "Antigravity returned empty refreshed credentials".to_owned())?;
    let id = credential_id.to_owned();
    let name = account.display_name();
    let account_identity = account
        .email
        .as_deref()
        .and_then(normalize_account_identity);
    let timestamp = crate::infra::db::utc_timestamp_now()
        .map_err(|_| "could not timestamp refreshed Antigravity credentials".to_owned())?;
    state
        .db
        .write(move |transaction| {
            let mut key = transaction
                .provider_api_key(&id)?
                .ok_or(StorageError::NotFound)?;
            let provider_id = key.text("provider_id")?.to_owned();
            let provider = transaction
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            if provider.text("adapter_id")? != crate::provider_adapters::ANTIGRAVITY_ADAPTER_ID {
                return Err(StorageError::Conflict);
            }
            crate::infra::db::providers::ensure_provider_not_deleting(&provider)?;
            let previous_identity_index =
                crate::infra::db::providers::provider_api_key_identity_index_key(&key)?;
            key.insert("name", Field::Text(name.clone()));
            key.insert("secret", Field::Bytes(encrypted.clone()));
            if let Some(identity) = account_identity.as_deref() {
                key.insert("oauth_account_identity", Field::Text(identity.to_owned()));
            }
            key.insert("invalid", Field::Bool(false));
            key.insert("last_error", Field::Null);
            key.insert("last_test_passed", Field::Bool(true));
            key.insert("last_test_status", Field::I64(200));
            key.insert("last_tested_at", Field::Text(timestamp.clone()));
            transaction.put_provider_api_key(&id, &key)?;
            if let Some(identity) = account_identity.as_deref() {
                if let Some(identity_index) = previous_identity_index {
                    transaction.delete_provider_api_key_from_index(&identity_index)?;
                }
                transaction.put_provider_api_key_identity_index(&provider_id, identity, &id)?;
            }
            if key.boolean("enabled")? {
                transaction.put_provider_api_key_index(true, &provider_id, &id)?;
            }
            Ok(())
        })
        .await
        .map_err(|_| "could not save refreshed Antigravity credentials".to_owned())
}

pub(super) async fn mark_reauthentication_required(
    state: &AdapterServices,
    credential_id: &str,
) -> Result<(), String> {
    let id = credential_id.to_owned();
    state
        .db
        .write(move |transaction| {
            let Some(mut key) = transaction.provider_api_key(&id)? else {
                return Ok(());
            };
            let provider_id = key.text("provider_id")?.to_owned();
            let provider = transaction
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            crate::infra::db::providers::ensure_provider_not_deleting(&provider)?;
            let was_invalid = key.boolean("invalid")?;
            key.insert("invalid", Field::Bool(true));
            key.insert(
                "last_error",
                Field::Text("Antigravity account must be reconnected".to_owned()),
            );
            key.insert("last_test_passed", Field::Bool(false));
            transaction.put_provider_api_key(&id, &key)?;
            if key.boolean("enabled")? {
                transaction.delete_provider_api_key_availability(&provider_id, &id)?;
            }
            if !was_invalid {
                let mut provider = transaction
                    .provider_record(&provider_id)?
                    .ok_or(StorageError::NotFound)?;
                provider.insert(
                    "invalid_api_key_count",
                    Field::I64(provider.integer("invalid_api_key_count")?.saturating_add(1)),
                );
                transaction.put_provider(&provider_id, &provider)?;
            }
            Ok(())
        })
        .await
        .map_err(|_| "could not mark Antigravity account for reconnection".to_owned())
}
