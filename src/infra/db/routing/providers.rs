//! Provider persistence helpers shared by admin, gateway and adapters.

use std::collections::BTreeMap;

/// Whether any provider credential is stored. Credentials are encrypted with
/// `EXOROUTE_MASTER_KEY`, so their presence decides whether a missing key may be
/// generated.
pub async fn has_provider_credentials(
    database: &crate::infra::storage::Database,
) -> Result<bool, crate::infra::storage::StorageError> {
    database
        .read(|transaction| {
            Ok(!transaction
                .scan_prefix::<crate::infra::storage::Record>(
                    crate::infra::storage::Table::ProviderApiKeys,
                    "",
                    1,
                )?
                .is_empty())
        })
        .await
}

use crate::{
    infra::{
        db::{fields::provider_fields as pf, keys as dbkeys},
        storage::{Field, Record, StorageError, Table, WriteTxn},
    },
    provider_adapters,
};
use sha2::Digest;

pub const DEFAULT_LOCAL_RPM_TARGET: u32 = 40;
pub const DEFAULT_KEY_STRATEGY: &str = "priority";
pub const KEY_STRATEGY_ROUND_ROBIN: &str = "round_robin";

pub fn provider_is_deleting(provider: &Record) -> Result<bool, StorageError> {
    provider.provider_is_deleting()
}

pub fn ensure_provider_not_deleting(provider: &Record) -> Result<(), StorageError> {
    if provider_is_deleting(provider)? {
        return Err(StorageError::Conflict);
    }
    Ok(())
}

pub fn stored_key_strategy(record: &Record) -> Result<String, StorageError> {
    record.provider_key_strategy()
}

pub fn adapter_is_auth_none_only(adapter_id: &str) -> bool {
    provider_adapters::preset_for_adapter(adapter_id).is_some_and(|preset| {
        preset.supported_auth_types.len() == 1 && preset.supported_auth_types[0] == "none"
    })
}

pub fn adapter_has_local_quota_tracking(adapter_id: &str) -> bool {
    provider_adapters::capabilities(adapter_id)
        .is_some_and(|capabilities| capabilities.local_quota_tracking)
}

pub fn stored_local_rpm_target(
    record: &Record,
    adapter_id: &str,
) -> Result<Option<u32>, StorageError> {
    if !adapter_has_local_quota_tracking(adapter_id) {
        return Ok(None);
    }
    let target = record
        .optional_integer(pf::LOCAL_RPM_TARGET)?
        .map(u32::try_from)
        .transpose()
        .map_err(|_| StorageError::Invalid("stored local RPM target is invalid".to_owned()))?
        .unwrap_or(DEFAULT_LOCAL_RPM_TARGET);
    if target == 0 {
        return Err(StorageError::Invalid(
            "stored local RPM target must be positive".to_owned(),
        ));
    }
    Ok(Some(target))
}

pub fn stored_thinking_settings(record: &Record) -> Result<(String, Option<String>), StorageError> {
    let mode = record
        .optional_text(pf::THINKING_MODE)?
        .unwrap_or(crate::protocol::DEFAULT_THINKING_MODE)
        .to_owned();
    let override_text = record
        .optional_text(pf::THINKING_OVERRIDE)?
        .map(str::to_owned);
    crate::protocol::parse_thinking_handling(&mode, override_text.as_deref())
        .map_err(|error| StorageError::Invalid(error.to_owned()))?;
    Ok((mode, override_text))
}

pub fn stored_custom_headers(
    record: &Record,
    master_key: Option<&[u8; 32]>,
) -> Result<BTreeMap<String, String>, String> {
    let Some(stored) = record
        .optional_bytes(pf::CUSTOM_HEADERS)
        .map_err(|error| error.to_string())?
    else {
        return Ok(BTreeMap::new());
    };
    let serialized = crate::security::decrypt_secret(
        master_key,
        &crate::security::SecretContext::provider(
            record.text(pf::ID).map_err(|error| error.to_string())?,
            "custom_headers",
        ),
        Some(stored),
    )?
    .ok_or_else(|| "stored provider custom headers are empty".to_owned())?;
    let headers: BTreeMap<String, String> = serde_json::from_str(&serialized)
        .map_err(|_| "stored provider custom headers are invalid".to_owned())?;
    // Re-validate with the save-path rules (canonical names, bounded values,
    // total size) so a corrupt stored blob fails closed on the gateway too.
    let mut normalized = BTreeMap::new();
    for (name, value) in &headers {
        let trimmed = name.trim();
        if trimmed.is_empty() || trimmed.len() > 128 {
            return Err("custom header names must contain between 1 and 128 bytes".to_owned());
        }
        let canonical = crate::security::egress::provider_custom_header_name(trimmed)
            .map_err(|_| "custom header name is invalid or reserved".to_owned())?;
        if value.len() > 4096 || http::HeaderValue::from_str(value).is_err() {
            return Err(
                "custom header values must contain at most 4096 valid header bytes".to_owned(),
            );
        }
        if normalized
            .insert(canonical.as_str().to_owned(), value.clone())
            .is_some()
        {
            return Err("custom header names cannot be duplicated".to_owned());
        }
    }
    let encoded = serde_json::to_vec(&normalized)
        .map_err(|_| "custom headers could not be serialized".to_owned())?;
    if encoded.len() > 256 * 1024 {
        return Err("custom headers exceed the 256 KiB total limit".to_owned());
    }
    Ok(normalized)
}

fn hex_hash(value: &str) -> String {
    let digest = sha2::Sha256::digest(value.as_bytes());
    let mut encoded = String::with_capacity(digest.len().saturating_mul(2));
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(encoded, "{byte:02x}");
    }
    encoded
}

pub fn provider_name_index_key(name: &str, id: &str) -> Result<String, StorageError> {
    let key = format!("{}/{}", name.to_lowercase(), hex_hash(id));
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}

pub fn provider_prefix_index_key(model_prefix: &str) -> Result<String, StorageError> {
    let key = format!("provider_model_prefix/{model_prefix}");
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}

pub fn provider_deletion_index_key(provider_id: &str) -> Result<String, StorageError> {
    let key = format!("provider_deleting/{}", hex_hash(provider_id));
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}

fn slugify_prefix(name: &str) -> String {
    let slug = name
        .trim()
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() {
                character.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>()
        .split('-')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    if slug.is_empty() {
        "provider".to_owned()
    } else {
        slug
    }
}

pub fn normalized_provider_model_prefix(
    value: Option<&str>,
    provider_id: &str,
) -> Result<String, &'static str> {
    let fallback;
    let value = match value.map(str::trim).filter(|value| !value.is_empty()) {
        Some(value) => value,
        None => {
            fallback = slugify_prefix(provider_id);
            fallback.as_str()
        }
    };
    let normalized = value.to_ascii_lowercase();
    let valid = normalized.len() <= 64
        && normalized.bytes().enumerate().all(|(index, byte)| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || (index > 0 && b"._-".contains(&byte))
        });
    if !valid {
        return Err(
            "model prefix must start with a letter or number and contain only letters, numbers, dots, underscores, or hyphens (64 characters maximum)",
        );
    }
    Ok(normalized)
}

pub fn normalized_provider_model_prefix_for_adapter(
    value: Option<&str>,
    provider_id: &str,
    adapter_id: &str,
) -> Result<String, &'static str> {
    let supplied = value.map(str::trim).filter(|value| !value.is_empty());
    let default = provider_adapters::preset_for_adapter(adapter_id)
        .and_then(|preset| preset.default_model_prefix);
    normalized_provider_model_prefix(supplied.or(default), provider_id)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ProviderDeletionPhase {
    ApiKeys,
    ApiKeyAvailability,
    ApiKeyCreated,
    Models,
    ModelIndexes,
    RouteTargets,
    Finish,
}

impl ProviderDeletionPhase {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ApiKeys => "api_keys",
            Self::ApiKeyAvailability => "api_key_availability",
            Self::ApiKeyCreated => "api_key_created",
            Self::Models => "models",
            Self::ModelIndexes => "model_indexes",
            Self::RouteTargets => "route_targets",
            Self::Finish => "finish",
        }
    }
    pub fn parse(value: &str) -> Result<Self, StorageError> {
        match value {
            "api_keys" => Ok(Self::ApiKeys),
            "api_key_availability" => Ok(Self::ApiKeyAvailability),
            "api_key_created" => Ok(Self::ApiKeyCreated),
            "models" => Ok(Self::Models),
            "model_indexes" => Ok(Self::ModelIndexes),
            "route_targets" => Ok(Self::RouteTargets),
            "finish" => Ok(Self::Finish),
            _ => Err(StorageError::Invalid(
                "provider deletion phase is malformed".to_owned(),
            )),
        }
    }
    pub fn next(self) -> Self {
        match self {
            Self::RouteTargets => Self::ApiKeys,
            Self::ApiKeys => Self::ApiKeyAvailability,
            Self::ApiKeyAvailability => Self::ApiKeyCreated,
            Self::ApiKeyCreated => Self::Models,
            Self::Models => Self::ModelIndexes,
            Self::ModelIndexes => Self::Finish,
            Self::Finish => Self::Finish,
        }
    }
}

pub fn validate_provider_deletion_state(provider: &Record) -> Result<bool, StorageError> {
    let deleting = provider_is_deleting(provider)?;
    if deleting {
        ProviderDeletionPhase::parse(provider.text(pf::DELETION_PHASE)?)?;
        if provider.boolean(pf::ENABLED)? {
            return Err(StorageError::Invalid(
                "provider marked for deletion is still enabled".to_owned(),
            ));
        }
    } else if !matches!(provider.field(pf::DELETION_PHASE), None | Some(Field::Null)) {
        return Err(StorageError::Invalid(
            "provider deletion phase exists without a deletion tombstone".to_owned(),
        ));
    }
    Ok(deleting)
}

pub fn provider_model_prefix_value(record: &Record, id: &str) -> Result<String, StorageError> {
    match record.optional_text(pf::MODEL_PREFIX)? {
        Some(value) if !value.trim().is_empty() => Ok(value.trim().to_ascii_lowercase()),
        _ => {
            let adapter_id = record
                .optional_text(pf::ADAPTER_ID)?
                .unwrap_or(provider_adapters::GENERIC_ADAPTER_ID);
            normalized_provider_model_prefix_for_adapter(None, id, adapter_id)
                .map_err(|message| StorageError::Invalid(message.to_owned()))
        }
    }
}

pub struct ProviderApiKeyRecordData<'a> {
    pub id: &'a str,
    pub provider_id: &'a str,
    pub name: &'a str,
    pub secret: &'a [u8],
    pub last_error: Option<&'a str>,
    pub last_test_passed: bool,
    pub last_test_state: &'static str,
    pub last_test_status: Option<i64>,
    pub tested_at: &'a str,
    pub created_at: &'a str,
}

pub fn provider_api_key_record(data: ProviderApiKeyRecordData<'_>) -> Record {
    use crate::infra::db::fields::provider_api_key_fields as f;
    let ProviderApiKeyRecordData {
        id,
        provider_id,
        name,
        secret,
        last_error,
        last_test_passed,
        last_test_state,
        last_test_status,
        tested_at,
        created_at,
    } = data;
    Record::new()
        .with(f::ID, Field::Text(id.to_owned()))
        .with(f::PROVIDER_ID, Field::Text(provider_id.to_owned()))
        .with(f::CREDENTIAL_TYPE, Field::Text("api_key".to_owned()))
        .with(f::NAME, Field::Text(name.to_owned()))
        .with(f::SECRET, Field::Bytes(secret.to_vec()))
        .with(f::USAGE_BUDGET_5H_MICROS, Field::Null)
        .with(f::USAGE_BUDGET_7D_MICROS, Field::Null)
        .with(f::USAGE_BUDGET_30D_MICROS, Field::Null)
        .with(f::ENABLED, Field::Bool(true))
        .with(f::INVALID, Field::Bool(false))
        .with(
            f::LAST_ERROR,
            last_error
                .map(|v| Field::Text(v.to_owned()))
                .unwrap_or(Field::Null),
        )
        .with(f::LAST_TEST_PASSED, Field::Bool(last_test_passed))
        .with(f::LAST_TEST_STATE, Field::Text(last_test_state.to_owned()))
        .with(
            f::LAST_TEST_STATUS,
            last_test_status.map(Field::I64).unwrap_or(Field::Null),
        )
        .with(f::LAST_TESTED_AT, Field::Text(tested_at.to_owned()))
        .with(f::LAST_USED_AT, Field::Null)
        .with(f::CREATED_AT, Field::Text(created_at.to_owned()))
}

pub fn provider_api_key_order_position(record: &Record) -> Result<String, StorageError> {
    use crate::infra::db::fields::provider_api_key_fields as f;
    if let Some(position) = record.optional_text(f::ORDER_POSITION)? {
        return Ok(position.to_owned());
    }
    Ok(format!(
        "{}/{}",
        record.text(f::CREATED_AT)?,
        record.text(f::ID)?
    ))
}

pub fn provider_api_key_index_keys(
    record: &Record,
) -> Result<(String, String, String), StorageError> {
    use crate::infra::db::fields::provider_api_key_fields as f;
    let id = record.text(f::ID)?;
    let provider_id = record.text(f::PROVIDER_ID)?;
    Ok((
        dbkeys::provider_api_key_index_key(provider_id, id, false)?,
        dbkeys::provider_api_key_order_key(provider_id, &provider_api_key_order_position(record)?)?,
        dbkeys::provider_api_key_index_key(
            provider_id,
            id,
            record.boolean(f::ENABLED)? && !record.boolean(f::INVALID)?,
        )?,
    ))
}

pub fn provider_api_key_identity_index_key(
    record: &Record,
) -> Result<Option<String>, StorageError> {
    use crate::infra::db::fields::provider_api_key_fields as f;
    if record.optional_text(f::CREDENTIAL_TYPE)? != Some("oauth") {
        return Ok(None);
    }
    let Some(identity) = record.optional_text(f::OAUTH_ACCOUNT_IDENTITY)? else {
        return Ok(None);
    };
    Ok(Some(dbkeys::provider_api_key_identity_index_key(
        record.text(f::PROVIDER_ID)?,
        identity,
        record.text(f::ID)?,
    )?))
}

pub fn store_provider_api_key(
    transaction: &mut WriteTxn<'_, '_>,
    record: &Record,
) -> Result<(), StorageError> {
    use crate::infra::db::fields::provider_api_key_fields as f;
    let id = record.text(f::ID)?;
    let provider_id = record.text(f::PROVIDER_ID)?;
    let provider = transaction
        .get::<Record>(Table::Providers, provider_id)?
        .ok_or(StorageError::NotFound)?;
    ensure_provider_not_deleting(&provider)?;
    let (all_index, created_index, _) = provider_api_key_index_keys(record)?;
    transaction.put_if_absent(Table::ProviderApiKeys, id, record)?;
    transaction.put_if_absent(Table::ProviderApiKeyIndex, &all_index, &id.to_owned())?;
    transaction.put_if_absent(
        Table::ProviderApiKeyCreatedIndex,
        &created_index,
        &id.to_owned(),
    )?;
    if record.boolean(f::ENABLED)? && !record.boolean(f::INVALID)? {
        let available_index = dbkeys::provider_api_key_index_key(provider_id, id, true)?;
        transaction.put_if_absent(
            Table::ProviderApiKeyAvailabilityIndex,
            &available_index,
            &id.to_owned(),
        )?;
    }
    if let Some(identity_index) = provider_api_key_identity_index_key(record)? {
        transaction.put_if_absent(Table::ProviderApiKeyIndex, &identity_index, &id.to_owned())?;
    }
    Ok(())
}
