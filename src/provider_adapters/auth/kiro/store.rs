use super::account::{KiroAccount, unix_now};
use super::refresh::refresh_account;
use super::{MAX_ACCOUNT_BYTES, REFRESH_LEAD_SECONDS};
use crate::provider_adapters::AdapterServices;
use crate::{
    infra::db::stores::{ProviderKeyStoreMut, ProviderReadStore},
    infra::storage::{Field, Record, StorageError},
    provider_adapters::{AdapterOAuthAccount, KIRO_ADAPTER_ID},
    security,
    state::AppState,
};
use serde_json::Value;

/// Through the shared OAuth storage pipeline (O-10).
pub(crate) async fn save_kiro_account(
    state: &AdapterServices,
    provider_id: &str,
    account: AdapterOAuthAccount,
) -> Result<(), String> {
    let account = KiroAccount::decode(&account.payload)
        .map_err(|_| "Kiro returned invalid account credentials".to_owned())?;
    let serialized = crate::provider_adapters::oauth_store::encode_oauth_account(&account, "Kiro")?;
    crate::provider_adapters::oauth_store::save_oauth_account_record(
        state,
        provider_id,
        crate::provider_adapters::oauth_store::OAuthAccountSave {
            adapter_ids: &[KIRO_ADAPTER_ID],
            label: "Kiro",
            serialized,
            display_name: account.display_name(),
            identity: Some(account.identity()),
            extra_fields: Vec::new(),
        },
    )
    .await
}

/// Loads the stored account a gateway request must authenticate as, refreshing
/// the access token first when it is inside the expiry lead window.
pub(crate) async fn account_for_use(
    state: &AdapterServices,
    credential_id: &str,
) -> Result<KiroAccount, String> {
    let lock = state
        .providers
        .provider_token_refresh_lock(credential_id)
        .await;
    let _guard = lock.lock().await;
    let encrypted = state
        .db
        .read({
            let id = credential_id.to_owned();
            move |transaction| {
                let Some(key) = transaction.provider_api_key(&id)? else {
                    return Ok(None);
                };
                if !key.boolean("enabled")?
                    || key.boolean("invalid")?
                    || key.optional_text("credential_type")? != Some("oauth")
                {
                    return Ok(None);
                }
                let provider_id = key.text("provider_id")?.to_owned();
                let provider = transaction
                    .provider_record(&provider_id)?
                    .ok_or(StorageError::NotFound)?;
                if provider.text("adapter_id")? != KIRO_ADAPTER_ID {
                    return Ok(None);
                }
                Ok(Some(key.bytes("secret")?.to_vec()))
            }
        })
        .await
        .map_err(|_| "could not load the Kiro account".to_owned())?
        .ok_or_else(|| "Kiro account was removed, disabled, or needs reconnecting".to_owned())?;
    if encrypted.len() > MAX_ACCOUNT_BYTES {
        return Err("stored Kiro account data exceeded its size limit".to_owned());
    }
    let serialized = security::decrypt_secret(
        state.config.master_key.as_ref(),
        &crate::security::SecretContext::oauth_account(credential_id),
        Some(&encrypted),
    )
    .map_err(|_| "could not decrypt Kiro account; check EXOROUTE_MASTER_KEY".to_owned())?
    .ok_or_else(|| "Kiro account credentials are empty".to_owned())?;
    if serialized.len() > MAX_ACCOUNT_BYTES {
        return Err("stored Kiro account data exceeded its size limit".to_owned());
    }
    let value: Value = serde_json::from_str(&serialized)
        .map_err(|_| "stored Kiro account data is invalid".to_owned())?;
    let mut account = KiroAccount::decode(&value)?;
    if account.expires_at <= unix_now().saturating_add(REFRESH_LEAD_SECONDS) {
        refresh_account(state, &mut account).await?;
        persist_refresh(state, credential_id, &account).await?;
    }
    Ok(account)
}

/// Writes a refreshed account back over its existing credential record.
async fn persist_refresh(
    state: &AdapterServices,
    credential_id: &str,
    account: &KiroAccount,
) -> Result<(), String> {
    let serialized = serde_json::to_string(account)
        .map_err(|_| "could not encode Kiro account credentials".to_owned())?;
    if serialized.len() > MAX_ACCOUNT_BYTES {
        return Err("stored Kiro account data exceeded its size limit".to_owned());
    }
    let encrypted = security::encrypt_secret(
        state.config.master_key.as_ref(),
        &crate::security::SecretContext::oauth_account(credential_id),
        &serialized,
    )
    .map_err(|_| "could not encrypt Kiro account credentials".to_owned())?
    .ok_or_else(|| "Kiro returned empty account credentials".to_owned())?;
    let id = credential_id.to_owned();
    state
        .db
        .write(move |transaction| {
            let mut key = transaction
                .provider_api_key(&id)?
                .ok_or(StorageError::NotFound)?;
            key.insert("secret", Field::Bytes(encrypted.clone()));
            transaction.put_provider_api_key(&id, &key)
        })
        .await
        .map_err(|_| "could not save the refreshed Kiro account".to_owned())
}
