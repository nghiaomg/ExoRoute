//! The one OAuth account storage pipeline (O-10).
//!
//! Every OAuth adapter used to carry a near-identical private copy of this
//! flow: read the provider row, check its adapter id, serialise the
//! account, encrypt it, then insert the credential record or update the
//! existing row the identity index points at. The copies differed only in
//! the account codec, the display name, the identity key, and the provider
//! label used in diagnostics — everything else, including the transaction
//! shape, is shared here.
//!
//! Adapters keep only what is genuinely theirs: decoding their account
//! payload and extracting identity/display name. Loading a stored account
//! ([`load_oauth_account_secret`]) and rewriting one in place
//! ([`replace_oauth_account_secret`]) go through the same module for the
//! same reason.

use crate::infra::db::stores::{ProviderModelStore, ProviderReadStore};
use crate::{
    infra::db::{
        fields::{provider_api_key_fields as pkf, provider_fields as pf},
        stores::{ProviderKeyStoreMut, ProviderStore, ProviderStoreMut},
    },
    infra::storage::{Field, Record, StorageError},
    provider_adapters::{AdapterOAuthAccount, AdapterServices},
    security,
};

/// The adapter-specific facts the shared save pipeline needs. `label` is the
/// provider name used in user-facing diagnostics ("Muse", "Kilo Code", …).
pub(crate) struct OAuthAccountSave<'a> {
    /// Provider rows whose `adapter_id` may store this account. One entry for
    /// most adapters; Qoder accepts both its international and CN ids.
    pub adapter_ids: &'a [&'static str],
    pub label: &'static str,
    /// Serialised account credentials.
    pub serialized: String,
    pub display_name: String,
    /// Normalised identity key used by the secondary index, when the account
    /// carries one.
    pub identity: Option<String>,
    /// Extra record fields (for example a Cline tier marker).
    pub extra_fields: Vec<(&'static str, Field)>,
}

impl<'a> OAuthAccountSave<'a> {
    fn allows(&self, adapter_id: &str) -> bool {
        self.adapter_ids.contains(&adapter_id)
    }
}

/// Encrypts and stores the account a sign-in or import just produced.
///
/// Reconnecting the same account updates the stored credential instead of
/// adding a second one. The lookup is a single bounded secondary-index scan,
/// so no provider-wide credential scan happens here. When the adapter has no
/// identity key, the existing-row lookup falls back to the provider's
/// created index, matching the lineage these adapters shared.
pub(crate) async fn save_oauth_account_record(
    state: &AdapterServices,
    provider_id: &str,
    save: OAuthAccountSave<'_>,
) -> Result<(), String> {
    let label = save.label;
    let provider_id_owned = provider_id.to_owned();
    let adapter_ids: Vec<&'static str> = save.adapter_ids.to_vec();
    let load_error = format!("could not load provider for {label} sign-in");
    let stored_adapter = state
        .db
        .read(move |transaction| {
            transaction
                .provider_record(&provider_id_owned)?
                .map(|record| record.text(pf::ADAPTER_ID).map(str::to_owned))
                .transpose()
        })
        .await
        .map_err(|_| load_error)?
        .ok_or_else(|| "provider no longer exists".to_owned())?;
    if !adapter_ids.iter().any(|allowed| *allowed == stored_adapter) {
        return Err(format!("provider settings changed during {label} sign-in"));
    }

    let key_id = uuid::Uuid::new_v4().to_string();
    let encrypt_error = format!("could not encrypt {label} account credentials");
    let empty_error = format!("{label} returned an empty account credential");
    let encrypted = security::encrypt_secret(
        state.config.master_key.as_ref(),
        &security::SecretContext::oauth_account(&key_id),
        &save.serialized,
    )
    .map_err(|_| encrypt_error.clone())?
    .ok_or_else(|| empty_error.clone())?;
    let now = crate::infra::db::utc_timestamp_now()
        .map_err(|_| format!("could not save {label} account credentials"))?;
    let display_name = save.display_name.clone();
    let identity = save.identity.clone();
    let provider_id = provider_id.to_owned();
    let mut record = crate::infra::db::providers::provider_api_key_record(
        crate::infra::db::providers::ProviderApiKeyRecordData {
            id: &key_id,
            provider_id: &provider_id,
            name: &display_name,
            secret: &encrypted,
            last_error: None,
            last_test_passed: true,
            last_test_state: "completed",
            last_test_status: Some(200),
            tested_at: &now,
            created_at: &now,
        },
    );
    record.insert(pkf::CREDENTIAL_TYPE, Field::Text("oauth".to_owned()));
    if let Some(identity) = identity.as_deref() {
        record.insert(
            pkf::OAUTH_ACCOUNT_IDENTITY,
            Field::Text(identity.to_owned()),
        );
    }
    for (field, value) in &save.extra_fields {
        record.insert(*field, value.clone());
    }
    let master_key = state.config.master_key;
    let serialized = save.serialized.clone();
    // The write re-checks the stored adapter id inside the transaction. The
    // allowed list is owned here so the closure captures no borrow of `save`.
    let allowed_ids: Vec<String> = save.adapter_ids.iter().map(|id| (*id).to_owned()).collect();
    let allow = move |adapter_id: &str| allowed_ids.iter().any(|allowed| allowed == adapter_id);
    state
        .db
        .write(move |transaction| {
            let mut provider = transaction
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            crate::infra::db::providers::ensure_provider_not_deleting(&provider)?;
            if !allow(provider.text(pf::ADAPTER_ID)?) {
                return Err(StorageError::Conflict);
            }

            // Reconnecting the same account updates its row. With an identity
            // key the lookup is the bounded identity-index scan; without one
            // it falls back to the provider's created index, bounded by the
            // same single-row read. The first matching oauth row wins, as it
            // did in every per-adapter copy.
            let existing_id = match identity.as_deref() {
                Some(identity) => transaction
                    .provider_key_ids_by_identity(&provider_id, identity, 1)?
                    .into_iter()
                    .next(),
                None => transaction
                    .provider_key_ids_created(&provider_id, 1)?
                    .into_iter()
                    .next()
                    .filter(|key_id| {
                        transaction
                            .provider_api_key(key_id)
                            .ok()
                            .flatten()
                            .is_some_and(|existing| {
                                existing.text(pkf::PROVIDER_ID).ok().as_deref()
                                    == Some(provider_id.as_str())
                                    && existing.optional_text(pkf::CREDENTIAL_TYPE).ok().flatten()
                                        == Some("oauth")
                            })
                    }),
            };

            let Some(existing_id) = existing_id else {
                let count = provider
                    .integer(pf::API_KEY_COUNT)?
                    .checked_add(1)
                    .ok_or_else(|| {
                        StorageError::Invalid("provider credential count overflowed".to_owned())
                    })?;
                provider.insert(pf::API_KEY_COUNT, Field::I64(count));
                transaction.put_provider(&provider_id, &provider)?;
                return crate::infra::db::providers::store_provider_api_key(transaction, &record);
            };

            let mut existing = transaction
                .provider_api_key(&existing_id)?
                .ok_or(StorageError::NotFound)?;
            if existing.text(pkf::PROVIDER_ID)? != provider_id
                || existing.optional_text(pkf::CREDENTIAL_TYPE)? != Some("oauth")
            {
                return Err(StorageError::Conflict);
            }
            let was_invalid = existing.boolean(pkf::INVALID)?;
            existing.insert(pkf::NAME, Field::Text(display_name.clone()));
            // Reconnect replaces the credential payload, so always re-encrypt
            // it under the actual stored record id (legacy rows migrate here).
            existing.insert(
                "secret",
                Field::Bytes(
                    security::encrypt_for_storage(
                        master_key.as_ref(),
                        &security::SecretContext::oauth_account(&existing_id),
                        &serialized,
                    )
                    .map_err(StorageError::Invalid)?,
                ),
            );
            existing.insert(pkf::CREDENTIAL_TYPE, Field::Text("oauth".to_owned()));
            if let Some(identity) = identity.as_deref() {
                existing.insert(
                    pkf::OAUTH_ACCOUNT_IDENTITY,
                    Field::Text(identity.to_owned()),
                );
            }
            for (field, value) in &save.extra_fields {
                existing.insert(*field, value.clone());
            }
            existing.insert(pkf::INVALID, Field::Bool(false));
            existing.insert(pkf::LAST_ERROR, Field::Null);
            existing.insert(pkf::LAST_TEST_PASSED, Field::Bool(true));
            existing.insert(pkf::LAST_TEST_STATUS, Field::I64(200));
            existing.insert(pkf::LAST_TESTED_AT, Field::Text(now.clone()));
            transaction.put_provider_api_key(&existing_id, &existing)?;
            if existing.boolean(pkf::ENABLED)? {
                transaction.put_provider_api_key_index(true, &provider_id, &existing_id)?;
            }
            if was_invalid {
                provider.insert(
                    pf::INVALID_API_KEY_COUNT,
                    Field::I64(
                        provider
                            .integer(pf::INVALID_API_KEY_COUNT)?
                            .saturating_sub(1)
                            .max(0),
                    ),
                );
                transaction.put_provider(&provider_id, &provider)?;
            }
            Ok(())
        })
        .await
        .map_err(|_| format!("could not save {label} account credentials"))?;
    let _ = (encrypt_error, empty_error);
    Ok(())
}

/// Loads the encrypted secret bytes of a stored OAuth credential whose
/// provider row still uses one of `adapter_ids`. Returns `Ok(None)` when the
/// credential is missing, disabled, or no longer belongs to the adapter.
/// `include_invalid` keeps a credential that was marked invalid — Muse
/// keeps one because its durable device token can still repair it.
pub(crate) async fn load_oauth_account_secret(
    state: &AdapterServices,
    credential_id: &str,
    adapter_ids: &[&'static str],
    include_invalid: bool,
    not_found_message: String,
    load_error: String,
) -> Result<Vec<u8>, String> {
    let id = credential_id.to_owned();
    let allowed: Vec<String> = adapter_ids.iter().map(|id| (*id).to_owned()).collect();
    let stored = state
        .db
        .read(move |transaction| {
            let Some(key) = transaction.provider_api_key(&id)? else {
                return Ok(None);
            };
            if !key.boolean(pkf::ENABLED)?
                || (!include_invalid && key.boolean(pkf::INVALID)?)
                || key.optional_text(pkf::CREDENTIAL_TYPE)? != Some("oauth")
            {
                return Ok(None);
            }
            let provider_id = key.text(pkf::PROVIDER_ID)?.to_owned();
            let provider = transaction
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            let adapter_id = provider.text(pf::ADAPTER_ID)?.to_owned();
            if !allowed.iter().any(|id| *id == adapter_id) {
                return Ok(None);
            }
            Ok(Some(key.bytes(pkf::SECRET)?.to_vec()))
        })
        .await
        .map_err(|_| load_error)?
        .ok_or(not_found_message)?;
    Ok(stored)
}

/// Rewrites a stored OAuth credential's secret in place after a token
/// refresh or repair, clearing the rejected-key state so the credential
/// returns to rotation. Only the secret and the test/invalid bookkeeping
/// change: the credential id, its identity index, and its display name stay
/// as they are.
pub(crate) async fn replace_oauth_account_secret(
    state: &AdapterServices,
    credential_id: &str,
    adapter_ids: &[&'static str],
    encrypted_secret: Vec<u8>,
    clear_rejected_state: bool,
    label: &'static str,
) -> Result<(), String> {
    let id = credential_id.to_owned();
    let allowed: Vec<String> = adapter_ids.iter().map(|id| (*id).to_owned()).collect();
    let now = if clear_rejected_state {
        Some(
            crate::infra::db::utc_timestamp_now()
                .map_err(|_| format!("could not save {label} account credentials"))?,
        )
    } else {
        None
    };
    state
        .db
        .write(move |transaction| {
            let Some(mut key) = transaction.provider_api_key(&id)? else {
                return Err(StorageError::NotFound);
            };
            if key.optional_text(pkf::CREDENTIAL_TYPE)? != Some("oauth") {
                return Err(StorageError::Conflict);
            }
            let provider_id = key.text(pkf::PROVIDER_ID)?.to_owned();
            let Some(mut provider) = transaction.provider_record(&provider_id)? else {
                return Err(StorageError::NotFound);
            };
            crate::infra::db::providers::ensure_provider_not_deleting(&provider)?;
            let allowed_adapter = provider.text(pf::ADAPTER_ID)?.to_owned();
            if !allowed
                .iter()
                .any(|allowed_id| *allowed_id == allowed_adapter)
            {
                return Err(StorageError::Conflict);
            }
            let was_invalid = key.boolean(pkf::INVALID)?;
            let enabled = key.boolean(pkf::ENABLED)?;
            key.insert(pkf::SECRET, Field::Bytes(encrypted_secret.clone()));
            if clear_rejected_state {
                let now = now.as_ref().expect("timestamp read for clearing state");
                key.insert(pkf::INVALID, Field::Bool(false));
                key.insert(pkf::LAST_ERROR, Field::Null);
                key.insert(pkf::LAST_TEST_PASSED, Field::Bool(true));
                key.insert(pkf::LAST_TEST_STATUS, Field::I64(200));
                key.insert(pkf::LAST_TESTED_AT, Field::Text(now.clone()));
            }
            transaction.put_provider_api_key(&id, &key)?;
            if clear_rejected_state && enabled {
                transaction.put_provider_api_key_index(true, &provider_id, &id)?;
            }
            if clear_rejected_state && was_invalid {
                provider.insert(
                    pf::INVALID_API_KEY_COUNT,
                    Field::I64(
                        provider
                            .integer(pf::INVALID_API_KEY_COUNT)?
                            .saturating_sub(1)
                            .max(0),
                    ),
                );
                transaction.put_provider(&provider_id, &provider)?;
            }
            Ok(())
        })
        .await
        .map_err(|_| format!("could not save {label} account credentials"))
}

/// The endpoint a stored credential's provider is configured with, bounded
/// to providers that still use one of `adapter_ids`.
pub(crate) async fn oauth_provider_base_url(
    state: &AdapterServices,
    credential_id: &str,
    adapter_ids: &[&'static str],
    label: &'static str,
) -> Result<String, String> {
    let id = credential_id.to_owned();
    let allowed: Vec<String> = adapter_ids.iter().map(|id| (*id).to_owned()).collect();
    state
        .db
        .read(move |transaction| {
            let key = transaction
                .provider_api_key(&id)?
                .ok_or(StorageError::NotFound)?;
            let provider_id = key.text(pkf::PROVIDER_ID)?.to_owned();
            let provider = transaction
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            let allowed_adapter = provider.text(pf::ADAPTER_ID)?.to_owned();
            if !allowed
                .iter()
                .any(|allowed_id| *allowed_id == allowed_adapter)
            {
                return Err(StorageError::Conflict);
            }
            Ok(provider.text(pf::BASE_URL)?.to_owned())
        })
        .await
        .map_err(|_| format!("could not load the {label} provider endpoint"))
}

/// Decodes an exchanged account payload into its typed account, reporting
/// the same diagnostic every store copy used.
pub(crate) fn decode_oauth_payload<T>(
    account: AdapterOAuthAccount,
    label: &'static str,
) -> Result<T, String>
where
    T: serde::de::DeserializeOwned,
{
    serde_json::from_value(account.payload)
        .map_err(|_| format!("{label} returned invalid account credentials"))
}

/// Serialises a typed account for storage, reporting the same diagnostic
/// every store copy used.
pub(crate) fn encode_oauth_account<T: serde::Serialize>(
    account: &T,
    label: &'static str,
) -> Result<String, String> {
    serde_json::to_string(account)
        .map_err(|_| format!("could not encode {label} account credentials"))
}
