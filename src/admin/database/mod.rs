use super::*;
use crate::{
    config::GatewayResourceLimits,
    infra::db::OperationalSettingsRecord,
    infra::storage::{Database, Field, Record, SnapshotEntry, Table},
    support::output_styles::OutputStylesSnapshot,
};
#[cfg(test)]
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};

mod backup_format;
mod export;
mod import;
mod preflight;
mod restore;
mod temp_dir;
mod validate;
#[cfg(test)]
pub(super) use backup_format::{decode_backup, encode_backup};
pub(super) use backup_format::{decode_backup_file, write_backup_archive};
pub(crate) use export::export_database;
pub(crate) use import::import_database;
pub(super) use preflight::preflight_backup_reader;
#[cfg(test)]
pub(super) use restore::restore_application_data;
pub(super) use restore::spawn_restore_reconciliation_task;
pub(crate) use temp_dir::{TempDirectory, cleanup_stale_temp_directories, create_private_temp_dir};
#[cfg(test)]
pub(super) use validate::route_target_key_components;
pub(super) use validate::validate_backup_payload;

const MAX_DATABASE_IMPORT_BYTES: u64 = 512 * 1024 * 1024;
const BACKUP_FORMAT_VERSION: u32 = 1;
const BACKUP_MAGIC: &[u8] = b"EXOROUTE-LMDB-BACKUP\0";
const BACKUP_CHECKSUM_BYTES: usize = 32;
const MAX_PROVIDER_KEYS_PER_BACKUP_RECORD: usize = 8 * 1024;

#[derive(Serialize, Deserialize)]
pub(super) struct BackupPayload {
    storage_format_version: u32,
    entries: Vec<SnapshotEntry>,
}

pub(super) struct RestoredRuntimeSettings {
    gateway_resource_limits: GatewayResourceLimits,
    operational_settings: OperationalSettingsRecord,
    output_styles: Option<OutputStylesSnapshot>,
    /// Budget-alert marker keys from the backup; restore drops them pre-commit.
    budget_alert_keys: std::collections::HashSet<String>,
}

enum BackupExportError {
    Normalize(&'static str),
    Write(&'static str),
}

#[derive(Deserialize)]
pub(super) struct DatabaseExportQuery {
    #[serde(default)]
    include_request_logs: bool,
}

/// Materialize defaults that were introduced after the first backup format so
/// an imported legacy record is upgraded before it is committed. This keeps a
/// subsequent export self-describing instead of relying on read-time defaults.
fn normalize_provider_defaults(entries: &mut [SnapshotEntry]) -> Result<(), &'static str> {
    for entry in entries
        .iter_mut()
        .filter(|entry| entry.table == Table::Providers)
    {
        let mut record: Record = bincode::deserialize(&entry.value)
            .map_err(|_| "A provider record in the backup is invalid.")?;
        let adapter_id = record
            .text("adapter_id")
            .map_err(|_| "A provider record in the backup is invalid.")?;
        let tracks_local_quota = provider_adapters::capabilities(adapter_id)
            .is_some_and(|capabilities| capabilities.local_quota_tracking);
        let mut changed = false;
        if tracks_local_quota
            && record
                .optional_integer("local_rpm_target")
                .map_err(|_| "A provider record in the backup is invalid.")?
                .is_none()
        {
            record.insert(
                "local_rpm_target",
                Field::I64(i64::from(super::providers::DEFAULT_LOCAL_RPM_TARGET)),
            );
            changed = true;
        }
        if record
            .optional_text("key_strategy")
            .map_err(|_| "A provider record in the backup is invalid.")?
            .is_none()
        {
            record.insert(
                "key_strategy",
                Field::Text(super::providers::DEFAULT_KEY_STRATEGY.to_owned()),
            );
            changed = true;
        }
        if changed {
            entry.value = bincode::serialize(&record)
                .map_err(|_| "The backup provider record could not be normalized.")?;
        }
    }
    Ok(())
}

/// Encrypt legacy plaintext webhook URLs in export snapshots so a backup
/// never carries a Discord/Telegram token in clear JSON. Encrypted records
/// keep their ciphertext untouched; legacy records without a usable master
/// key are redacted to the masked placeholder rather than exported raw.
fn normalize_webhook_secrets(
    entries: &mut [SnapshotEntry],
    master_key: Option<&[u8; 32]>,
) -> Result<(), &'static str> {
    use crate::infra::db::webhooks::{MASKED_URL, WebhookSettings};
    use crate::security::{SecretContext, encrypt_secret};
    for entry in entries.iter_mut().filter(|entry| {
        entry.table == Table::Integrations && entry.key == crate::infra::db::webhooks::SETTINGS_KEY
    }) {
        let mut record: Record = bincode::deserialize(&entry.value)
            .map_err(|_| "A webhook record in the backup is invalid.")?;
        if record
            .optional_bytes("url_secret")
            .map_err(|_| "A webhook record in the backup is invalid.")?
            .is_some()
        {
            continue;
        }
        let raw = record
            .optional_text("settings")
            .map_err(|_| "A webhook record in the backup is invalid.")?
            .ok_or("A webhook record in the backup is invalid.")?;
        if raw.len() > 64 * 1024 {
            return Err("A webhook record in the backup is invalid.");
        }
        let mut settings: WebhookSettings =
            serde_json::from_str(raw).map_err(|_| "A webhook record in the backup is invalid.")?;
        let legacy_url = settings
            .url
            .strip_prefix("legacy-plaintext:")
            .map(str::to_owned)
            .filter(|value| !value.is_empty() && value != MASKED_URL)
            .or_else(|| {
                if settings.url.is_empty() || settings.url == MASKED_URL {
                    None
                } else {
                    Some(settings.url.clone())
                }
            });
        let Some(legacy_url) = legacy_url else {
            continue;
        };
        match encrypt_secret(master_key, &SecretContext::webhook_url(), &legacy_url) {
            Ok(Some(ciphertext)) => {
                settings.url = format!("legacy-plaintext:{MASKED_URL}");
                let payload = serde_json::to_string(&settings)
                    .map_err(|_| "A webhook record in the backup is invalid.")?;
                record.insert("settings", Field::Text(payload));
                record.insert("url_secret", Field::Bytes(ciphertext));
            }
            _ => {
                // No usable master key: redact instead of exporting plaintext.
                settings.url = format!("legacy-plaintext:{MASKED_URL}");
                let payload = serde_json::to_string(&settings)
                    .map_err(|_| "A webhook record in the backup is invalid.")?;
                record.insert("settings", Field::Text(payload));
            }
        }
        entry.value = bincode::serialize(&record)
            .map_err(|_| "A webhook record in the backup is invalid.")?;
    }
    Ok(())
}

#[cfg(test)]
mod provider_default_tests {
    use super::*;

    #[test]
    fn legacy_provider_records_are_upgraded_before_restore() {
        let legacy = Record::new()
            .with("id", Field::Text("legacy-nim".to_owned()))
            .with("adapter_id", Field::Text("nvidia_nim".to_owned()));
        let configured = Record::new()
            .with("id", Field::Text("configured-nim".to_owned()))
            .with("adapter_id", Field::Text("nvidia_nim".to_owned()))
            .with("local_rpm_target", Field::I64(75));
        let generic = Record::new()
            .with("id", Field::Text("generic".to_owned()))
            .with("adapter_id", Field::Text("generic".to_owned()))
            .with(
                "key_strategy",
                Field::Text(crate::infra::db::providers::KEY_STRATEGY_ROUND_ROBIN.to_owned()),
            );
        let mut entries = [
            ("legacy-nim", legacy),
            ("configured-nim", configured),
            ("generic", generic),
        ]
        .into_iter()
        .map(|(key, record)| SnapshotEntry {
            table: Table::Providers,
            key: key.to_owned(),
            value: bincode::serialize(&record).expect("serialize provider"),
        })
        .collect::<Vec<_>>();

        normalize_provider_defaults(&mut entries).expect("normalize provider defaults");

        let decoded = entries
            .iter()
            .map(|entry| {
                (
                    entry.key.as_str(),
                    bincode::deserialize::<Record>(&entry.value).expect("decode provider"),
                )
            })
            .collect::<HashMap<_, _>>();
        assert_eq!(
            decoded
                .get("legacy-nim")
                .expect("legacy provider")
                .integer("local_rpm_target")
                .expect("default target"),
            i64::from(crate::admin::providers::DEFAULT_LOCAL_RPM_TARGET)
        );
        assert_eq!(
            decoded
                .get("configured-nim")
                .expect("configured provider")
                .integer("local_rpm_target")
                .expect("configured target"),
            75
        );
        assert_eq!(
            decoded
                .get("generic")
                .expect("generic provider")
                .optional_integer("local_rpm_target")
                .expect("optional target"),
            None
        );
        for key in ["legacy-nim", "configured-nim"] {
            assert_eq!(
                decoded
                    .get(key)
                    .expect("provider")
                    .text("key_strategy")
                    .expect("default key strategy"),
                crate::admin::providers::DEFAULT_KEY_STRATEGY
            );
        }
        assert_eq!(
            decoded
                .get("generic")
                .expect("generic provider")
                .text("key_strategy")
                .expect("stored key strategy"),
            crate::infra::db::providers::KEY_STRATEGY_ROUND_ROBIN
        );
    }
}

/// Validate the fixed-width outer bincode layout before serde can reserve a
/// Vec based on an attacker-controlled length. The backup format uses
/// `with_fixint_encoding()`: u32 enum/version tags and u64 string/vector
/// lengths, all little-endian.
#[cfg(test)]
fn preflight_backup_payload(bytes: &[u8]) -> Result<(), &'static str> {
    fn take_u32(bytes: &[u8], offset: &mut usize) -> Result<u32, &'static str> {
        let end = offset
            .checked_add(4)
            .ok_or("The backup payload length is invalid.")?;
        let value = bytes
            .get(*offset..end)
            .ok_or("The backup payload is truncated.")?;
        *offset = end;
        Ok(u32::from_le_bytes(
            value
                .try_into()
                .map_err(|_| "The backup payload is truncated.")?,
        ))
    }

    fn take_u64(bytes: &[u8], offset: &mut usize) -> Result<u64, &'static str> {
        let end = offset
            .checked_add(8)
            .ok_or("The backup payload length is invalid.")?;
        let value = bytes
            .get(*offset..end)
            .ok_or("The backup payload is truncated.")?;
        *offset = end;
        Ok(u64::from_le_bytes(
            value
                .try_into()
                .map_err(|_| "The backup payload is truncated.")?,
        ))
    }

    fn skip(bytes: &[u8], offset: &mut usize, length: u64) -> Result<(), &'static str> {
        let length = usize::try_from(length).map_err(|_| "The backup payload is too large.")?;
        let end = offset
            .checked_add(length)
            .ok_or("The backup payload length is invalid.")?;
        if end > bytes.len() {
            return Err("The backup payload is truncated.");
        }
        *offset = end;
        Ok(())
    }

    let mut offset = 0;
    let storage_version = take_u32(bytes, &mut offset)?;
    if !crate::infra::storage::is_readable_storage_version(storage_version) {
        return Err("This LMDB storage format version is not supported by this ExoRoute build.");
    }
    let entry_count = usize::try_from(take_u64(bytes, &mut offset)?)
        .map_err(|_| "The backup contains too many records.")?;
    if entry_count > crate::infra::storage::MAX_SNAPSHOT_ENTRIES {
        return Err("The backup contains too many records.");
    }
    for _ in 0..entry_count {
        let table = usize::try_from(take_u32(bytes, &mut offset)?)
            .map_err(|_| "The backup contains an unknown record type.")?;
        if table >= Table::ALL.len() {
            return Err("The backup contains an unknown record type.");
        }
        let key_len = take_u64(bytes, &mut offset)?;
        if key_len == 0 || key_len > 500 {
            return Err("The backup contains an invalid storage key.");
        }
        skip(bytes, &mut offset, key_len)?;
        let value_len = take_u64(bytes, &mut offset)?;
        if value_len > crate::infra::storage::MAX_SNAPSHOT_RECORD_BYTES as u64 {
            return Err("The backup contains a record larger than the supported limit.");
        }
        skip(bytes, &mut offset, value_len)?;
    }
    if offset != bytes.len() {
        return Err("The backup payload contains trailing data.");
    }
    Ok(())
}

fn rebuild_backup_secondary_indexes(entries: &mut Vec<SnapshotEntry>) -> Result<(), &'static str> {
    use crate::infra::db::rebuild as rb;
    let dictionary = crate::infra::storage::request_log_dictionary_from_entries(entries);
    entries.retain(|entry| !rb::is_derived_index(entry.table));
    let mut indexes = Vec::new();
    for entry in entries.iter() {
        let record: Record = match entry.table {
            Table::Providers
            | Table::ProviderApiKeys
            | Table::ProviderModels
            | Table::Routes
            | Table::RouteTargets
            | Table::Proxies
            | Table::ProxyEndpoints
            | Table::ApiKeys
            | Table::RequestLogs
            | Table::UsageWindows
            | Table::ProviderUsageMeters => {
                if entry.table == Table::RequestLogs {
                    crate::infra::storage::decode_request_log_bytes(
                        &entry.value,
                        dictionary.as_deref(),
                    )
                    .map_err(|_| "The backup contains an invalid primary record.")?
                } else {
                    bincode::deserialize(&entry.value)
                        .map_err(|_| "The backup contains an invalid primary record.")?
                }
            }
            _ => continue,
        };
        match entry.table {
            Table::Providers => rb::index_provider_record(&mut indexes, &record)?,
            Table::ProviderApiKeys => rb::index_provider_api_key(&mut indexes, &record)?,
            Table::ProviderModels => rb::index_provider_model(&mut indexes, &record)?,
            Table::Routes => rb::index_route(&mut indexes, &record)?,
            Table::RouteTargets => rb::index_route_target(&mut indexes, &record, &entry.key)?,
            Table::Proxies => rb::index_proxy(&mut indexes, &record)?,
            Table::ProxyEndpoints => rb::index_proxy_endpoint(&mut indexes, &record, &entry.key)?,
            Table::ApiKeys => rb::index_gateway_api_key(&mut indexes, &record)?,
            Table::RequestLogs => rb::index_request_log(&mut indexes, &record)?,
            Table::ProviderUsageMeters => rb::index_provider_usage_meter(&record, &entry.key)?,
            Table::UsageWindows => rb::index_usage_window(&mut indexes, &record, &entry.key)?,
            _ => {}
        }
    }
    entries.extend(indexes);
    Ok(())
}

#[cfg(test)]
mod tests;
