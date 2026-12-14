use super::account::QoderAccount;
use super::{MAX_ACCOUNT_BYTES, MAX_TOKEN_BYTES};
use crate::provider_adapters::AdapterServices;
use crate::{
    infra::db::stores::{ProviderKeyStoreMut, ProviderReadStore},
    infra::storage::{Field, Record, StorageError},
    provider_adapters::{AdapterOAuthAccount, QODER_ADAPTER_ID, QODER_CN_ADAPTER_ID},
    security,
    state::AppState,
};
use serde_json::Value;

fn is_qoder_adapter(adapter_id: &str) -> bool {
    adapter_id == QODER_ADAPTER_ID || adapter_id == QODER_CN_ADAPTER_ID
}

/// Through the shared OAuth storage pipeline (O-10).
pub(crate) async fn save_qoder_account(
    state: &AdapterServices,
    provider_id: &str,
    account: AdapterOAuthAccount,
) -> Result<(), String> {
    let account = QoderAccount::from_device_approval(&account.payload)
        .map_err(|_| "Qoder returned invalid account credentials".to_owned())?;
    let serialized =
        crate::provider_adapters::oauth_store::encode_oauth_account(&account, "Qoder")?;
    crate::provider_adapters::oauth_store::save_oauth_account_record(
        state,
        provider_id,
        crate::provider_adapters::oauth_store::OAuthAccountSave {
            adapter_ids: &[QODER_ADAPTER_ID, QODER_CN_ADAPTER_ID],
            label: "Qoder",
            serialized,
            display_name: account.display_name(),
            identity: Some(account.identity()),
            extra_fields: Vec::new(),
        },
    )
    .await
}

/// The endpoint the credential's provider is configured with.
#[allow(dead_code)]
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
            if !is_qoder_adapter(provider.text("adapter_id")?) {
                return Err(StorageError::Conflict);
            }
            Ok(provider.text("base_url")?.to_owned())
        })
        .await
        .map_err(|_| "could not load the Qoder provider endpoint".to_owned())
}

/// Loads the stored account a gateway request or probe must authenticate as.
pub(crate) async fn account_for_use(
    state: &AdapterServices,
    credential_id: &str,
) -> Result<QoderAccount, String> {
    let id = credential_id.to_owned();
    let stored = state
        .db
        .read(move |tx| {
            let Some(key) = tx.provider_api_key(&id)? else {
                return Ok(None);
            };
            if !key.boolean("enabled")?
                || key.boolean("invalid")?
                || key.optional_text("credential_type")? != Some("oauth")
            {
                return Ok(None);
            }
            let provider_id = key.text("provider_id")?.to_owned();
            let provider = tx
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            if !is_qoder_adapter(provider.text("adapter_id")?) {
                return Ok(None);
            }
            Ok(Some(key.bytes("secret")?.to_vec()))
        })
        .await
        .map_err(|_| "could not load the Qoder account".to_owned())?
        .ok_or_else(|| "Qoder account was removed, disabled, or needs reconnecting".to_owned())?;
    if stored.len() > MAX_ACCOUNT_BYTES {
        return Err("stored Qoder account data exceeded its size limit".to_owned());
    }
    let serialized = security::decrypt_secret(
        state.config.master_key.as_ref(),
        &crate::security::SecretContext::oauth_account(credential_id),
        Some(&stored),
    )
    .map_err(|_| "could not decrypt Qoder account; check EXOROUTE_MASTER_KEY".to_owned())?
    .ok_or_else(|| "Qoder account credentials are empty".to_owned())?;
    if serialized.len() > MAX_ACCOUNT_BYTES || serialized.len() > MAX_TOKEN_BYTES + 1024 {
        return Err("stored Qoder account data exceeded its size limit".to_owned());
    }
    let value: Value = serde_json::from_str(&serialized)
        .map_err(|_| "stored Qoder account data is invalid".to_owned())?;
    QoderAccount::decode(&value).map_err(|_| "stored Qoder account data is invalid".to_owned())
}
