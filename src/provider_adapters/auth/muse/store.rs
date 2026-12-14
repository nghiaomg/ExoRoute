use super::MAX_ACCOUNT_BYTES;
use super::account::MuseAccount;
use crate::infra::db::stores::{ProviderModelStore, ProviderReadStore};
use crate::provider_adapters::AdapterServices;
use crate::{
    infra::db::stores::{ProviderKeyStoreMut, ProviderStore, ProviderStoreMut},
    infra::storage::{Field, Record, StorageError, Table},
    provider_adapters::{AdapterOAuthAccount, MUSE_ADAPTER_ID},
    security,
    state::AppState,
};

/// What a gateway request or probe learned about a stored account.
pub(crate) struct LoadedMuseAccount {
    pub(crate) account: MuseAccount,
    /// The stored account has no usable inference key yet, so the durable
    /// device token must be exchanged for one before the account can serve a
    /// request.
    pub(crate) needs_remint: bool,
}

/// Through the shared OAuth storage pipeline (O-10).
pub(crate) async fn save_muse_account(
    state: &AdapterServices,
    provider_id: &str,
    account: AdapterOAuthAccount,
) -> Result<(), String> {
    let account = MuseAccount::decode(&account.payload)
        .map_err(|_| "Muse returned invalid account credentials".to_owned())?;
    let serialized = crate::provider_adapters::oauth_store::encode_oauth_account(&account, "Muse")?;
    crate::provider_adapters::oauth_store::save_oauth_account_record(
        state,
        provider_id,
        crate::provider_adapters::oauth_store::OAuthAccountSave {
            adapter_ids: &[MUSE_ADAPTER_ID],
            label: "Muse",
            serialized,
            display_name: account.display_name(),
            identity: Some(account.identity()),
            extra_fields: Vec::new(),
        },
    )
    .await
}

/// Rewrites a stored account after the inference key was replaced, clearing the
/// rejected-key state so the credential returns to rotation.
///
/// Only the secret and the test/invalid bookkeeping change: the credential id,
/// its identity index, and its display name stay as they are, so a repaired
/// account keeps its position in the operator's key list.
pub(crate) async fn persist_account(
    state: &AdapterServices,
    credential_id: &str,
    account: &MuseAccount,
) -> Result<(), String> {
    let serialized = serde_json::to_string(account)
        .map_err(|_| "could not encode Muse account credentials".to_owned())?;
    if serialized.len() > MAX_ACCOUNT_BYTES {
        return Err("Muse account data exceeded its size limit".to_owned());
    }
    let encrypted = security::encrypt_secret(
        state.config.master_key.as_ref(),
        &crate::security::SecretContext::oauth_account(credential_id),
        &serialized,
    )
    .map_err(|_| "could not encrypt Muse account credentials".to_owned())?
    .ok_or_else(|| "Muse account credentials are empty".to_owned())?;
    let now = crate::infra::db::utc_timestamp_now()
        .map_err(|_| "could not save Muse account credentials".to_owned())?;
    let id = credential_id.to_owned();
    state
        .db
        .write(move |transaction| {
            let Some(mut key) = transaction.provider_api_key(&id)? else {
                return Err(StorageError::NotFound);
            };
            if key.optional_text("credential_type")? != Some("oauth") {
                return Err(StorageError::Conflict);
            }
            let provider_id = key.text("provider_id")?.to_owned();
            let Some(mut provider) = transaction.provider_record(&provider_id)? else {
                return Err(StorageError::NotFound);
            };
            crate::infra::db::providers::ensure_provider_not_deleting(&provider)?;
            if provider.text("adapter_id")? != MUSE_ADAPTER_ID {
                return Err(StorageError::Conflict);
            }
            let was_invalid = key.boolean("invalid")?;
            let enabled = key.boolean("enabled")?;
            key.insert("secret", Field::Bytes(encrypted.clone()));
            key.insert("invalid", Field::Bool(false));
            key.insert("last_error", Field::Null);
            key.insert("last_test_passed", Field::Bool(true));
            key.insert("last_test_status", Field::I64(200));
            key.insert("last_tested_at", Field::Text(now.clone()));
            transaction.put_provider_api_key(&id, &key)?;
            if enabled {
                transaction.put_provider_api_key_index(true, &provider_id, &id)?;
            }
            if was_invalid {
                provider.insert(
                    "invalid_api_key_count",
                    Field::I64(
                        provider
                            .integer("invalid_api_key_count")?
                            .saturating_sub(1)
                            .max(0),
                    ),
                );
                transaction.put_provider(&provider_id, &provider)?;
            }
            Ok(())
        })
        .await
        .map_err(|_| "could not save Muse account credentials".to_owned())
}

/// Records the throttle state of a mint attempt that did not leave the account
/// holding a usable key.
///
/// Only the encrypted account secret changes. The caller still hands the
/// credential to the normal invalidation path, so unlike [`persist_account`]
/// this deliberately does not clear `invalid`, mark the credential tested, or
/// touch the availability index — a failed mint is not a repaired credential.
pub(crate) async fn persist_remint_attempt(
    state: &AdapterServices,
    credential_id: &str,
    account: &MuseAccount,
) -> Result<(), String> {
    let serialized = serde_json::to_string(account)
        .map_err(|_| "could not encode Muse account credentials".to_owned())?;
    if serialized.len() > MAX_ACCOUNT_BYTES {
        return Err("Muse account data exceeded its size limit".to_owned());
    }
    let encrypted = security::encrypt_secret(
        state.config.master_key.as_ref(),
        &crate::security::SecretContext::oauth_account(credential_id),
        &serialized,
    )
    .map_err(|_| "could not encrypt Muse account credentials".to_owned())?
    .ok_or_else(|| "Muse account credentials are empty".to_owned())?;
    let id = credential_id.to_owned();
    state
        .db
        .write(move |transaction| {
            let Some(mut key) = transaction.provider_api_key(&id)? else {
                return Err(StorageError::NotFound);
            };
            if key.optional_text("credential_type")? != Some("oauth") {
                return Err(StorageError::Conflict);
            }
            let provider_id = key.text("provider_id")?.to_owned();
            let provider = transaction
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            if provider.text("adapter_id")? != MUSE_ADAPTER_ID {
                return Err(StorageError::Conflict);
            }
            key.insert("secret", Field::Bytes(encrypted.clone()));
            transaction.put_provider_api_key(&id, &key)?;
            Ok(())
        })
        .await
        .map_err(|_| "could not save the Muse account credentials".to_owned())
}

/// The endpoint the credential's provider is configured with, so catalog
/// discovery and remints call the same host the provider routes to.
pub(crate) async fn provider_base_url(
    state: &AdapterServices,
    credential_id: &str,
) -> Result<String, String> {
    let id = credential_id.to_owned();
    state
        .db
        .read(move |tx| {
            let key = tx.provider_api_key(&id)?.ok_or(StorageError::NotFound)?;
            let provider_id = key.text("provider_id")?.to_owned();
            let provider = tx
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            if provider.text("adapter_id")? != MUSE_ADAPTER_ID {
                return Err(StorageError::Conflict);
            }
            Ok(provider.text("base_url")?.to_owned())
        })
        .await
        .map_err(|_| "could not load the Muse provider endpoint".to_owned())
}

/// Loads the stored account a gateway request or probe must authenticate as.
///
/// Unlike a plain credential lookup this deliberately keeps an account that was
/// marked invalid: the durable device token behind it is still valid, so the
/// account can mint a replacement inference key instead of being dropped from
/// rotation. A credential that cannot be repaired is filtered out by the
/// rotation stage, not here.
pub(crate) async fn load_muse_account(
    state: &AdapterServices,
    credential_id: &str,
) -> Result<LoadedMuseAccount, String> {
    let id = credential_id.to_owned();
    let stored = state
        .db
        .read(move |tx| {
            let Some(key) = tx.provider_api_key(&id)? else {
                return Ok(None);
            };
            if !key.boolean("enabled")? || key.optional_text("credential_type")? != Some("oauth") {
                return Ok(None);
            }
            let provider_id = key.text("provider_id")?.to_owned();
            let provider = tx
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            if provider.text("adapter_id")? != MUSE_ADAPTER_ID {
                return Ok(None);
            }
            Ok(Some(key.bytes("secret")?.to_vec()))
        })
        .await
        .map_err(|_| "could not load the Muse account".to_owned())?
        .ok_or_else(|| "Muse account was removed, disabled, or needs reconnecting".to_owned())?;
    if stored.len() > MAX_ACCOUNT_BYTES {
        return Err("stored Muse account data exceeded its size limit".to_owned());
    }
    let serialized = security::decrypt_secret(
        state.config.master_key.as_ref(),
        &crate::security::SecretContext::oauth_account(credential_id),
        Some(&stored),
    )
    .map_err(|_| "could not decrypt Muse account; check EXOROUTE_MASTER_KEY".to_owned())?
    .ok_or_else(|| "Muse account credentials are empty".to_owned())?;
    if serialized.len() > MAX_ACCOUNT_BYTES {
        return Err("stored Muse account data exceeded its size limit".to_owned());
    }
    let account = MuseAccount::decode_str(&serialized)
        .map_err(|_| "stored Muse account data is invalid".to_owned())?;
    let needs_remint = account.needs_remint();
    Ok(LoadedMuseAccount {
        account,
        needs_remint,
    })
}
