//! Webhook settings and budget-alert records. Delivery lives in `crate::alerts`.

use serde::{Deserialize, Serialize};

use crate::{
    infra::storage::{Database, Field, Record, StorageError, Table},
    security::egress::validate_provider_url,
};

pub const SETTINGS_KEY: &str = "webhooks";
const MAX_URL_BYTES: usize = 2048;
const MAX_CHAT_ID_BYTES: usize = 128;
const PROVIDER_GENERIC: &str = "generic";
pub(crate) const PROVIDER_DISCORD: &str = "discord";
pub(crate) const PROVIDER_TELEGRAM: &str = "telegram";

pub const EVENT_CIRCUIT_BREAKER_OPEN: &str = "circuit_breaker_open";
pub const EVENT_BUDGET_THRESHOLD: &str = "budget_threshold";
pub const EVENT_PROVIDER_AUTH_ERROR: &str = "provider_auth_error";
pub const EVENT_QUOTA_LOW: &str = "quota_low";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct WebhookEvents {
    #[serde(default = "default_event_flag")]
    pub circuit_breaker_open: bool,
    #[serde(default = "default_event_flag")]
    pub budget_threshold: bool,
    #[serde(default = "default_event_flag")]
    pub provider_auth_error: bool,
    #[serde(default = "default_event_flag")]
    pub quota_low: bool,
}
fn default_event_flag() -> bool {
    true
}
impl Default for WebhookEvents {
    fn default() -> Self {
        Self {
            circuit_breaker_open: true,
            budget_threshold: true,
            provider_auth_error: true,
            quota_low: true,
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct WebhookSettings {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_provider")]
    pub provider: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub telegram_chat_id: String,
    #[serde(default)]
    pub events: WebhookEvents,
    #[serde(default, skip_serializing_if = "is_zero_revision")]
    pub revision: u64,
    #[serde(default, skip_serializing_if = "is_false")]
    pub allow_local_snapshot: bool,
}
fn is_zero_revision(v: &u64) -> bool {
    *v == 0
}
fn is_false(v: &bool) -> bool {
    !*v
}
fn default_provider() -> String {
    PROVIDER_GENERIC.to_owned()
}
impl Default for WebhookSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            provider: PROVIDER_GENERIC.to_owned(),
            url: String::new(),
            telegram_chat_id: String::new(),
            events: WebhookEvents::default(),
            revision: 0,
            allow_local_snapshot: false,
        }
    }
}
impl WebhookSettings {
    pub fn validate(&self, allow_local: bool) -> Result<(), String> {
        if self.url.len() > MAX_URL_BYTES || self.telegram_chat_id.len() > MAX_CHAT_ID_BYTES {
            return Err("webhook URL or chat ID is too long".to_owned());
        }
        if !matches!(
            self.provider.as_str(),
            PROVIDER_GENERIC | PROVIDER_DISCORD | PROVIDER_TELEGRAM
        ) {
            return Err("provider must be generic, discord, or telegram".to_owned());
        }
        if self.enabled {
            if self.url.trim().is_empty() {
                return Err("a webhook URL is required when alerts are enabled".to_owned());
            }
            if self.provider == PROVIDER_TELEGRAM && self.telegram_chat_id.trim().is_empty() {
                return Err("telegram_chat_id is required for telegram alerts".to_owned());
            }
            validate_provider_url(&self.url, allow_local)
                .map_err(|e| format!("webhook URL is not an allowed destination: {e}"))?;
        } else if !self.url.is_empty() {
            validate_provider_url(&self.url, allow_local)
                .map_err(|e| format!("webhook URL is not an allowed destination: {e}"))?;
        }
        Ok(())
    }
    pub fn wants(&self, event: &str) -> bool {
        self.enabled
            && match event {
                EVENT_CIRCUIT_BREAKER_OPEN => self.events.circuit_breaker_open,
                EVENT_BUDGET_THRESHOLD => self.events.budget_threshold,
                EVENT_PROVIDER_AUTH_ERROR => self.events.provider_auth_error,
                EVENT_QUOTA_LOW => self.events.quota_low,
                _ => false,
            }
    }
}

pub async fn load_settings(db: &Database) -> Result<WebhookSettings, StorageError> {
    let key = SETTINGS_KEY.to_owned();
    let record = db
        .read(move |t| t.get::<Record>(Table::Integrations, &key))
        .await?;
    let Some(record) = record else {
        return Ok(WebhookSettings::default());
    };
    let raw = record.optional_text("settings")?.ok_or_else(|| {
        StorageError::Invalid("webhook settings record is missing its settings field".to_owned())
    })?;
    serde_json::from_str(raw)
        .map_err(|e| StorageError::Codec(format!("stored webhook settings are invalid: {e}")))
}

pub async fn save_settings(
    db: &Database,
    settings: &WebhookSettings,
    allow_local: bool,
) -> Result<bool, StorageError> {
    let mut next = settings.clone();
    next.revision = settings
        .revision
        .checked_add(1)
        .ok_or_else(|| StorageError::Invalid("webhook settings revision overflow".to_owned()))?;
    next.allow_local_snapshot = allow_local;
    let payload = serde_json::to_string(&next)
        .map_err(|e| StorageError::Codec(format!("webhook settings cannot be encoded: {e}")))?;
    let record = Record::new().with("settings", Field::Text(payload));
    let key = SETTINGS_KEY.to_owned();
    let expected = settings.revision;
    db.write(move |t| {
        let current = t.get::<Record>(Table::Integrations, &key)?;
        let current_revision = match &current {
            Some(existing) => match existing.optional_text("settings")? {
                Some(raw) => serde_json::from_str::<WebhookSettings>(raw)
                    .map(|p| p.revision)
                    .unwrap_or(0),
                None => 0,
            },
            None => 0,
        };
        if current_revision != expected {
            return Ok(false);
        }
        t.put(Table::Integrations, &key, &record)?;
        Ok(true)
    })
    .await
}

fn budget_stage_key(key_id: &str, stage: u64) -> String {
    format!("budget-alert/{key_id}/{stage}")
}

pub(crate) async fn budget_stage_sent(db: &Database, key_id: &str, stage: u64) -> bool {
    let key = budget_stage_key(key_id, stage);
    db.read(move |t| t.get::<Record>(Table::Integrations, &key))
        .await
        .map(|r| r.is_some())
        .unwrap_or(false)
}

/// Marks a budget stage as alerted. Returns true only for the call that stored it.
pub(crate) async fn record_budget_stage_sent(db: &Database, key_id: &str, stage: u64) -> bool {
    let key = budget_stage_key(key_id, stage);
    db.write(move |t| {
        if t.get::<Record>(Table::Integrations, &key)?.is_some() {
            return Ok(false);
        }
        t.put(
            Table::Integrations,
            &key,
            &Record::new().with("sent", Field::Bool(true)),
        )?;
        Ok(true)
    })
    .await
    .unwrap_or(false)
}

fn quota_alert_prefix(key_id: &str) -> String {
    format!("quota-alert/{key_id}/")
}

/// Claims the alert for one quota window, replacing the previous window's
/// marker. Returns true only for the call that stored it.
pub(crate) async fn claim_quota_alert(
    db: &Database,
    key_id: &str,
    quota_id: &str,
    window: i64,
) -> Result<bool, StorageError> {
    let prefix = format!(
        "{}{}/",
        quota_alert_prefix(key_id),
        quota_id.replace('/', "_")
    );
    let marker = format!("{prefix}{window}");
    db.write(move |t| {
        if t.get::<Record>(Table::Integrations, &marker)?.is_some() {
            return Ok(false);
        }
        t.delete_prefix(Table::Integrations, &prefix)?;
        t.put(
            Table::Integrations,
            &marker,
            &Record::new().with("sent", Field::Bool(true)),
        )?;
        Ok(true)
    })
    .await
}
