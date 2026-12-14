use crate::infra::db::fields::{provider_api_key_fields as pkf, provider_fields as pf};
use crate::infra::db::stores::{
    ProviderKeyStoreMut, ProviderModelStore, ProviderReadStore, ProviderStore, ProviderStoreMut,
};
use crate::{
    infra::storage::{Field, Record, StorageError, Table},
    protocol::{self, UpstreamProtocol},
    provider_adapters::keys::ProviderCredentialType,
    provider_adapters::{self, AdapterSseError},
    security::{SecretContext, decrypt_secret},
};
use http::StatusCode;
use serde_json::Value;
use std::collections::BTreeMap;

use super::super::streaming::UpstreamChunkStream;

pub(super) struct Provider {
    pub(super) id: String,
    pub(super) adapter_id: String,
    pub(super) base_url: String,
    pub(super) enabled: bool,
    pub(super) auth_type: String,
    pub(super) auth_header: Option<String>,
    pub(super) custom_headers: BTreeMap<String, String>,
    pub(super) secret: Option<String>,
    pub(super) preferred_protocol: UpstreamProtocol,
    pub(super) supported_protocols: Vec<String>,
    pub(super) thinking_mode: String,
    pub(super) thinking_override: Option<String>,
    pub(super) key_strategy: String,
    pub(super) proxy_id: Option<String>,
}

#[derive(Clone)]
pub(super) struct ProviderCredential {
    pub(super) id: Option<String>,
    pub(super) secret: Option<String>,
    pub(super) encrypted_secret: Option<Vec<u8>>,
    pub(super) credential_type: Option<ProviderCredentialType>,
}

pub(super) enum ProviderUpstreamResult {
    Response(reqwest::Response),
    Stream { chunks: UpstreamChunkStream },
    AdapterResponse { value: Value },
    AdapterSseFailure { error: AdapterSseError },
}

pub(super) async fn mark_provider_key_used(
    state: &crate::state::GatewayRuntime,
    credential: &ProviderCredential,
) {
    if let Some(key_id) = credential.id.as_deref().filter(|key_id| {
        state
            .gates
            .provider_key_last_used_updates
            .check(key_id)
            .allowed
    }) {
        let id = key_id.to_owned();
        let timestamp = match crate::infra::db::utc_timestamp_now() {
            Ok(timestamp) => timestamp,
            Err(error) => {
                tracing::debug!(%error, "could not timestamp provider API key usage");
                return;
            }
        };
        if let Err(error) = state
            .db()
            .write(move |transaction| {
                let Some(mut record) = transaction.provider_api_key(&id)? else {
                    return Ok(());
                };
                let provider_id = record.text(pkf::PROVIDER_ID)?.to_owned();
                let Some(provider) = transaction.provider_record(&provider_id)? else {
                    return Ok(());
                };
                if crate::infra::db::providers::provider_is_deleting(&provider)? {
                    return Ok(());
                }
                if record.boolean("invalid")? {
                    record.insert(pkf::INVALID, Field::Bool(false));
                    record.insert(pkf::INVALIDATED_AT, Field::Null);
                    record.insert(pkf::LAST_ERROR, Field::Null);
                    transaction.put_provider_api_key_index(true, &provider_id, &id)?;
                    if let Some(mut provider) = transaction.provider_record(&provider_id)? {
                        let invalid_count = provider
                            .integer("invalid_api_key_count")?
                            .saturating_sub(1)
                            .max(0);
                        provider.insert("invalid_api_key_count", Field::I64(invalid_count));
                        transaction.put_provider(&provider_id, &provider)?;
                    }
                    tracing::info!(
                        %provider_id,
                        provider_key_id = %id,
                        "provider API key recovered and marked usable after successful request"
                    );
                }
                record.insert(pkf::LAST_USED_AT, Field::Text(timestamp.clone()));
                transaction.put_provider_api_key(&id, &record)
            })
            .await
        {
            tracing::debug!(%error, provider_key_id = %key_id, "could not persist provider API key usage timestamp");
        }
    }
}

pub(super) async fn mark_provider_key_invalid(
    state: &crate::state::GatewayRuntime,
    provider_id: &str,
    key_id: &str,
    status: Option<StatusCode>,
) -> Result<(), StorageError> {
    let provider_id = provider_id.to_owned();
    let key_id = key_id.to_owned();
    let timestamp = crate::infra::db::utc_timestamp_now()?;
    let last_error = match status {
        Some(code) => format!("provider API key received HTTP {}", code.as_u16()),
        None => "provider API key rejected by upstream".to_owned(),
    };
    state
        .db()
        .write(move |transaction| {
            let Some(mut key) = transaction.provider_api_key(&key_id)? else {
                return Ok(());
            };
            if key.text(pkf::PROVIDER_ID)? != provider_id {
                return Err(StorageError::Invalid(
                    "provider API key belongs to a different provider".to_owned(),
                ));
            }
            let Some(provider) = transaction.provider_record(&provider_id)? else {
                return Ok(());
            };
            if crate::infra::db::providers::provider_is_deleting(&provider)? {
                return Ok(());
            }
            if key.boolean(pf::ENABLED)? && !key.boolean("invalid")? {
                transaction.delete_provider_api_key_availability(&provider_id, &key_id)?;
                if let Some(mut provider) = transaction.provider_record(&provider_id)? {
                    let invalid_count = provider
                        .integer("invalid_api_key_count")?
                        .checked_add(1)
                        .ok_or_else(|| {
                        StorageError::Invalid(
                            "provider invalid API key count overflowed".to_owned(),
                        )
                    })?;
                    provider.insert("invalid_api_key_count", Field::I64(invalid_count));
                    transaction.put_provider(&provider_id, &provider)?;
                }
            }
            key.insert(pkf::INVALID, Field::Bool(true));
            key.insert(pkf::INVALIDATED_AT, Field::Text(timestamp.clone()));
            key.insert(pkf::LAST_ERROR, Field::Text(last_error.clone()));
            key.insert(pkf::LAST_USED_AT, Field::Text(timestamp.clone()));
            transaction.put_provider_api_key(&key_id, &key)
        })
        .await
}

pub(super) fn decode_provider(
    record: &Record,
    master_key: Option<&[u8; 32]>,
) -> Result<Provider, String> {
    let adapter_id = record
        .text(pf::ADAPTER_ID)
        .map_err(|error| error.to_string())?;
    if provider_adapters::adapter(adapter_id).is_none() {
        return Err("provider adapter is not registered".to_owned());
    }
    let preferred = record
        .text(pf::PREFERRED_PROTOCOL)
        .map_err(|error| error.to_string())?;
    let protocols = record
        .text(pf::SUPPORTED_PROTOCOLS)
        .map_err(|error| error.to_string())?;
    let thinking_mode = record
        .optional_text(pf::THINKING_MODE)
        .map_err(|error| error.to_string())?
        .unwrap_or(protocol::DEFAULT_THINKING_MODE)
        .to_owned();
    let thinking_override = record
        .optional_text(pf::THINKING_OVERRIDE)
        .map_err(|error| error.to_string())?
        .map(str::to_owned);
    protocol::parse_thinking_handling(&thinking_mode, thinking_override.as_deref())
        .map_err(str::to_owned)?;
    let secret_bytes = record
        .optional_bytes(pf::SECRET)
        .map_err(|error| error.to_string())?;
    let custom_headers = crate::infra::db::providers::stored_custom_headers(record, master_key)?;
    Ok(Provider {
        id: record
            .text(pf::ID)
            .map_err(|error| error.to_string())?
            .to_owned(),
        adapter_id: adapter_id.to_owned(),
        base_url: record
            .text(pf::BASE_URL)
            .map_err(|error| error.to_string())?
            .to_owned(),
        enabled: record
            .boolean(pf::ENABLED)
            .map_err(|error| error.to_string())?,
        // Auth-none-only transports (local CLI, env-var credentials) always
        // run unauthenticated at the HTTP layer; normalize stale records that
        // stored bearer/header before the preset dropped api_keys.
        auth_type: if crate::infra::db::providers::adapter_is_auth_none_only(adapter_id) {
            "none".to_owned()
        } else {
            record
                .text(pf::AUTH_TYPE)
                .map_err(|error| error.to_string())?
                .to_owned()
        },
        auth_header: record
            .optional_text(pf::AUTH_HEADER)
            .map_err(|error| error.to_string())?
            .map(str::to_owned),
        custom_headers,
        secret: decrypt_secret(
            master_key,
            &SecretContext::provider(
                record.text(pf::ID).map_err(|error| error.to_string())?,
                "secret",
            ),
            secret_bytes,
        )?,
        preferred_protocol: preferred.parse()?,
        supported_protocols: serde_json::from_str(protocols).map_err(|e| e.to_string())?,
        thinking_mode,
        thinking_override,
        key_strategy: crate::infra::db::providers::stored_key_strategy(record)
            .map_err(|error| error.to_string())?,
        proxy_id: record
            .optional_text(pf::PROXY_ID)
            .map_err(|error| error.to_string())?
            .map(str::to_owned),
    })
}
