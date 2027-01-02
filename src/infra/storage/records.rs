//! Typed record primitives for the storage layer: table identifiers, the
//! dynamically typed `Record`/`Field` model, snapshot entries, and the shared
//! storage error type.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fmt;

/// Errors surfaced by the storage layer. Variants are intentionally coarse so
/// callers can react to retryable, conflict, and permanent failures without
/// inspecting engine internals.
#[derive(Debug)]
pub enum StorageError {
    /// The operation could not be admitted because the writer or reader gate is
    /// held, the operation budget is exhausted, or the engine reported a
    /// transient lock.
    Busy,
    /// The storage volume has no free space left for the write.
    Full,
    /// The database file failed its integrity check, or it is no longer the
    /// file this process opened. Reads and writes stop until an operator
    /// restores it from a backup.
    Corrupt(String),
    /// A write-if-absent or compare-and-swap expectation did not hold.
    Conflict,
    /// A required record or table is missing.
    NotFound,
    /// Input failed structural validation.
    Invalid(String),
    /// A record failed to decode or encode.
    Codec(String),
    /// A spawned blocking task failed or was cancelled before completing.
    Task(String),
    /// The storage engine reported an unrecoverable backend error.
    Backend(String),
    /// An I/O error while reading or writing storage files.
    Io(std::io::Error),
}

impl StorageError {
    pub fn is_busy(&self) -> bool {
        matches!(self, StorageError::Busy)
    }

    pub fn is_conflict(&self) -> bool {
        matches!(self, StorageError::Conflict)
    }
}

impl fmt::Display for StorageError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            StorageError::Busy => write!(formatter, "storage is busy"),
            StorageError::Full => write!(formatter, "storage volume is full"),
            StorageError::Corrupt(message) => {
                write!(formatter, "database integrity failure: {message}")
            }
            StorageError::Conflict => write!(formatter, "conflicting concurrent write"),
            StorageError::NotFound => write!(formatter, "record not found"),
            StorageError::Invalid(message) => write!(formatter, "invalid record: {message}"),
            StorageError::Codec(message) => write!(formatter, "record codec failure: {message}"),
            StorageError::Task(message) => write!(formatter, "storage task failed: {message}"),
            StorageError::Backend(message) => {
                write!(formatter, "storage backend error: {message}")
            }
            StorageError::Io(error) => write!(formatter, "storage I/O error: {error}"),
        }
    }
}

impl std::error::Error for StorageError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            StorageError::Io(error) => Some(error),
            _ => None,
        }
    }
}

impl From<std::io::Error> for StorageError {
    fn from(error: std::io::Error) -> Self {
        StorageError::Io(error)
    }
}

impl From<rusqlite::Error> for StorageError {
    fn from(error: rusqlite::Error) -> Self {
        match &error {
            rusqlite::Error::QueryReturnedNoRows => StorageError::NotFound,
            rusqlite::Error::SqliteFailure(failure, _) => match failure.code {
                // Another connection holds a conflicting lock. The caller can retry.
                rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::DatabaseLocked => {
                    StorageError::Busy
                }
                rusqlite::ErrorCode::DiskFull => StorageError::Full,
                rusqlite::ErrorCode::DatabaseCorrupt | rusqlite::ErrorCode::NotADatabase => {
                    StorageError::Corrupt(error.to_string())
                }
                _ => StorageError::Backend(error.to_string()),
            },
            _ => StorageError::Backend(error.to_string()),
        }
    }
}

/// The named tables backing the gateway. `ALL` is the authoritative
/// order used for environment setup and full-snapshot iteration; index tables
/// are named with an `Index` suffix by convention.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Hash, Serialize, Deserialize)]
#[repr(u8)]
pub enum Table {
    Meta,
    Providers,
    ProviderApiKeys,
    ProviderModels,
    ProviderUsageMeters,
    Routes,
    RouteTargets,
    ApiKeys,
    AdminAuth,
    AdminSessionFamilies,
    AdminRefreshTokens,
    SessionIndex,
    StreamRuns,
    StreamEvents,
    StreamRunApiKeyIndex,
    RequestLogs,
    RequestLogIndex,
    UsageMinutes,
    UsageWindows,
    UsageExpiryCursor,
    StatisticsState,
    StatisticsIndex,
    OutputStyles,
    OperationalSettings,
    GatewayResourceLimits,
    SettingsAudit,
    Indexes,
    ApiKeyIndex,
    ApiKeyTokenIndex,
    ProviderNameIndex,
    ProviderApiKeyIndex,
    ProviderApiKeyAvailabilityIndex,
    ProviderApiKeyCreatedIndex,
    ProviderModelIndex,
    RouteNameIndex,
    RouteTargetProviderIndex,
    RouteTargetComboIndex,
    Integrations,
    Proxies,
    ProxyEndpoints,
    ProxyNameIndex,
    ProxyEndpointRefIndex,
    ProxyProviderIndex,
    KeyPortalRevokedSessions,
    UsageSeriesMinutes,
    QuotaHistory,
    Conversations,
    RequestCaptures,
    RequestCaptureIndex,
}

impl Table {
    /// Request-log tables live in their own database file, so the high-volume
    /// telemetry writes do not share a file with configuration.
    pub(crate) fn in_request_log_file(self) -> bool {
        matches!(self, Table::RequestLogs | Table::RequestLogIndex)
    }

    /// Every table in environment-creation order. The order is part of the
    /// on-disk format: backup archives reference tables by this index.
    pub const ALL: &'static [Table] = &[
        Table::Meta,
        Table::Providers,
        Table::ProviderApiKeys,
        Table::ProviderModels,
        Table::ProviderUsageMeters,
        Table::Routes,
        Table::RouteTargets,
        Table::ApiKeys,
        Table::AdminAuth,
        Table::AdminSessionFamilies,
        Table::AdminRefreshTokens,
        Table::SessionIndex,
        Table::StreamRuns,
        Table::StreamEvents,
        Table::StreamRunApiKeyIndex,
        Table::RequestLogs,
        Table::RequestLogIndex,
        Table::UsageMinutes,
        Table::UsageWindows,
        Table::UsageExpiryCursor,
        Table::StatisticsState,
        Table::StatisticsIndex,
        Table::OutputStyles,
        Table::OperationalSettings,
        Table::GatewayResourceLimits,
        Table::SettingsAudit,
        Table::Indexes,
        Table::ApiKeyIndex,
        Table::ApiKeyTokenIndex,
        Table::ProviderNameIndex,
        Table::ProviderApiKeyIndex,
        Table::ProviderApiKeyAvailabilityIndex,
        Table::ProviderApiKeyCreatedIndex,
        Table::ProviderModelIndex,
        Table::RouteNameIndex,
        Table::RouteTargetProviderIndex,
        Table::RouteTargetComboIndex,
        Table::Integrations,
        Table::Proxies,
        Table::ProxyEndpoints,
        Table::ProxyNameIndex,
        Table::ProxyEndpointRefIndex,
        Table::ProxyProviderIndex,
        Table::KeyPortalRevokedSessions,
        Table::UsageSeriesMinutes,
        Table::QuotaHistory,
        Table::Conversations,
        Table::RequestCaptures,
        Table::RequestCaptureIndex,
    ];

    pub(crate) const fn name(self) -> &'static str {
        match self {
            Table::Meta => "meta",
            Table::Providers => "providers",
            Table::ProviderApiKeys => "provider_api_keys",
            Table::ProviderModels => "provider_models",
            Table::ProviderUsageMeters => "provider_usage_meters",
            Table::Routes => "routes",
            Table::RouteTargets => "route_targets",
            Table::ApiKeys => "api_keys",
            Table::AdminAuth => "admin_auth",
            Table::AdminSessionFamilies => "admin_session_families",
            Table::AdminRefreshTokens => "admin_refresh_tokens",
            Table::SessionIndex => "session_index",
            Table::StreamRuns => "stream_runs",
            Table::StreamEvents => "stream_events",
            Table::StreamRunApiKeyIndex => "stream_run_api_key_index",
            Table::RequestLogs => "request_logs",
            Table::RequestLogIndex => "request_log_index",
            Table::UsageMinutes => "usage_minutes",
            Table::UsageWindows => "usage_windows",
            Table::UsageExpiryCursor => "usage_expiry_cursor",
            Table::StatisticsState => "statistics_state",
            Table::StatisticsIndex => "statistics_index",
            Table::OutputStyles => "output_styles",
            Table::OperationalSettings => "operational_settings",
            Table::GatewayResourceLimits => "gateway_resource_limits",
            Table::SettingsAudit => "settings_audit",
            Table::Indexes => "indexes",
            Table::ApiKeyIndex => "api_key_index",
            Table::ApiKeyTokenIndex => "api_key_token_index",
            Table::ProviderNameIndex => "provider_name_index",
            Table::ProviderApiKeyIndex => "provider_api_key_index",
            Table::ProviderApiKeyAvailabilityIndex => "provider_api_key_availability_index",
            Table::ProviderApiKeyCreatedIndex => "provider_api_key_created_index",
            Table::ProviderModelIndex => "provider_model_index",
            Table::RouteNameIndex => "route_name_index",
            Table::RouteTargetProviderIndex => "route_target_provider_index",
            Table::RouteTargetComboIndex => "route_target_combo_index",
            Table::Integrations => "integrations",
            Table::Proxies => "proxies",
            Table::ProxyEndpoints => "proxy_endpoints",
            Table::ProxyNameIndex => "proxy_name_index",
            Table::ProxyEndpointRefIndex => "proxy_endpoint_ref_index",
            Table::ProxyProviderIndex => "proxy_provider_index",
            Table::KeyPortalRevokedSessions => "key_portal_revoked_sessions",
            Table::UsageSeriesMinutes => "usage_series_minutes",
            Table::QuotaHistory => "quota_history",
            Table::Conversations => "conversations",
            Table::RequestCaptures => "request_captures",
            Table::RequestCaptureIndex => "request_capture_index",
        }
    }
}

/// A dynamically typed field value. `Null` is distinct from absence so a
/// record can explicitly store "tested with no result".
#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub enum Field {
    Null,
    Bool(bool),
    I64(i64),
    Text(String),
    Bytes(Vec<u8>),
}

/// A flat string-keyed record. Records are the unit of backup/restore and are
/// validated (field count, name length, value size) before any write.
#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
pub struct Record {
    pub(crate) fields: BTreeMap<String, Field>,
}

impl Record {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with(mut self, name: impl Into<String>, value: Field) -> Self {
        self.fields.insert(name.into(), value);
        self
    }

    pub fn insert(&mut self, name: impl Into<String>, value: Field) {
        self.fields.insert(name.into(), value);
    }

    pub fn field(&self, name: &str) -> Option<&Field> {
        self.fields.get(name)
    }

    pub fn text(&self, name: &str) -> Result<&str, StorageError> {
        match self.fields.get(name) {
            Some(Field::Text(value)) => Ok(value),
            Some(Field::Null) | None => Err(StorageError::Invalid(format!(
                "record field '{name}' is missing"
            ))),
            _ => Err(StorageError::Invalid(format!(
                "record field '{name}' is not text"
            ))),
        }
    }

    pub fn optional_text(&self, name: &str) -> Result<Option<&str>, StorageError> {
        match self.fields.get(name) {
            Some(Field::Text(value)) => Ok(Some(value)),
            Some(Field::Null) | None => Ok(None),
            _ => Err(StorageError::Invalid(format!(
                "record field '{name}' is not text"
            ))),
        }
    }

    pub fn integer(&self, name: &str) -> Result<i64, StorageError> {
        match self.fields.get(name) {
            Some(Field::I64(value)) => Ok(*value),
            Some(Field::Null) | None => Err(StorageError::Invalid(format!(
                "record field '{name}' is missing"
            ))),
            _ => Err(StorageError::Invalid(format!(
                "record field '{name}' is not an integer"
            ))),
        }
    }

    pub fn optional_integer(&self, name: &str) -> Result<Option<i64>, StorageError> {
        match self.fields.get(name) {
            Some(Field::I64(value)) => Ok(Some(*value)),
            Some(Field::Null) | None => Ok(None),
            _ => Err(StorageError::Invalid(format!(
                "record field '{name}' is not an integer"
            ))),
        }
    }

    pub fn boolean(&self, name: &str) -> Result<bool, StorageError> {
        match self.fields.get(name) {
            Some(Field::Bool(value)) => Ok(*value),
            Some(Field::Null) | None => Err(StorageError::Invalid(format!(
                "record field '{name}' is missing"
            ))),
            _ => Err(StorageError::Invalid(format!(
                "record field '{name}' is not a boolean"
            ))),
        }
    }

    pub fn bytes(&self, name: &str) -> Result<&[u8], StorageError> {
        match self.fields.get(name) {
            Some(Field::Bytes(value)) => Ok(value),
            Some(Field::Null) | None => Err(StorageError::Invalid(format!(
                "record field '{name}' is missing"
            ))),
            _ => Err(StorageError::Invalid(format!(
                "record field '{name}' is not bytes"
            ))),
        }
    }

    pub fn optional_bytes(&self, name: &str) -> Result<Option<&[u8]>, StorageError> {
        match self.fields.get(name) {
            Some(Field::Bytes(value)) => Ok(Some(value)),
            Some(Field::Null) | None => Ok(None),
            _ => Err(StorageError::Invalid(format!(
                "record field '{name}' is not bytes"
            ))),
        }
    }
}

/// One key/value pair of a full snapshot, used by backup export/import.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SnapshotEntry {
    pub table: Table,
    pub key: String,
    pub value: Vec<u8>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn engine_errors_map_to_coarse_storage_errors() {
        let busy = rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_BUSY),
            None,
        );
        assert!(matches!(StorageError::from(busy), StorageError::Busy));
        assert!(matches!(
            StorageError::from(rusqlite::Error::QueryReturnedNoRows),
            StorageError::NotFound
        ));
        let invalid = rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_MISUSE),
            None,
        );
        assert!(matches!(
            StorageError::from(invalid),
            StorageError::Backend(_)
        ));
    }
}
