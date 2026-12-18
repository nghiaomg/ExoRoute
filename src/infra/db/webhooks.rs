//! Webhook settings persistence and delivery (neutral layer).
//!
//! The HTTP handlers stay in admin; gateway alerting depends only on this
//! module, so gateway never imports crate::admin.

use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tokio::sync::Semaphore;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{
    infra::storage::{Database, Field, Record, StorageError, Table},
    security::egress::{provider_client, validate_provider_url},
    security::{SecretContext, decrypt_secret, encrypt_secret},
    state::GatewayRuntime,
};

pub const SETTINGS_KEY: &str = "webhooks";
/// Placeholder returned by the admin GET when a URL is stored. The dashboard
/// sends this exact value back unchanged to keep the stored URL; any other
/// value replaces it. It is never a valid delivery URL.
pub const MASKED_URL: &str = "https://webhook.saved.invalid/********";
/// Prefix marking a legacy plaintext URL inside the stored JSON.
const LEGACY_URL_PREFIX: &str = "legacy-plaintext:";
/// Upper bound on simultaneous alert deliveries; excess alerts are dropped
/// (logged) instead of spawning unbounded tasks.
const MAX_CONCURRENT_ALERTS: usize = 16;
fn alert_semaphore() -> Arc<Semaphore> {
    static ALERTS: OnceLock<Arc<Semaphore>> = OnceLock::new();
    ALERTS
        .get_or_init(|| Arc::new(Semaphore::new(MAX_CONCURRENT_ALERTS)))
        .clone()
}
const MAX_URL_BYTES: usize = 2048;
const MAX_CHAT_ID_BYTES: usize = 128;
const MAX_DETAIL_BYTES: usize = 512;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
const PROVIDER_GENERIC: &str = "generic";
const PROVIDER_DISCORD: &str = "discord";
const PROVIDER_TELEGRAM: &str = "telegram";

pub const EVENT_CIRCUIT_BREAKER_OPEN: &str = "circuit_breaker_open";
pub const EVENT_BUDGET_THRESHOLD: &str = "budget_threshold";
pub const EVENT_PROVIDER_AUTH_ERROR: &str = "provider_auth_error";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct WebhookEvents {
    #[serde(default = "default_event_flag")]
    pub circuit_breaker_open: bool,
    #[serde(default = "default_event_flag")]
    pub budget_threshold: bool,
    #[serde(default = "default_event_flag")]
    pub provider_auth_error: bool,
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
        }
    }
}

/// Stored form: the URL never lives in the JSON. `url` holds either the
/// legacy plaintext marker (pre-encryption backups) or is empty when the
/// ciphertext field carries the secret. Runtime code always materializes
/// the real URL via `load_settings_with_master`.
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
    /// Base64-free raw ciphertext presence flag is unnecessary: the LMDB
    /// record carries a separate `url_secret` Bytes field. This struct field
    /// only exists so old JSON without it still parses.
    #[serde(default, skip_serializing)]
    pub url_secret_present: bool,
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
            url_secret_present: false,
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
                _ => false,
            }
    }
}

pub fn payload_for(settings: &WebhookSettings, event: &str, detail: &str) -> Value {
    let detail = if detail.len() > MAX_DETAIL_BYTES {
        let mut end = MAX_DETAIL_BYTES;
        while end > 0 && !detail.is_char_boundary(end) {
            end -= 1;
        }
        &detail[..end]
    } else {
        detail
    };
    let message = format!("ExoRoute alert: {event} \u{2014} {detail}");
    match settings.provider.as_str() {
        PROVIDER_DISCORD => json!({"content": message}),
        PROVIDER_TELEGRAM => {
            json!({"chat_id": settings.telegram_chat_id, "text": message, "parse_mode": "HTML"})
        }
        _ => json!({"event": event, "message": message, "detail": detail, "source": "exoroute"}),
    }
}

fn legacy_plaintext_url(settings: &WebhookSettings) -> Option<String> {
    if let Some(rest) = settings.url.strip_prefix(LEGACY_URL_PREFIX) {
        Some(rest.to_owned())
    } else if !settings.url.is_empty() && settings.url != MASKED_URL {
        // Pre-encryption backups stored the URL directly in JSON.
        Some(settings.url.clone())
    } else {
        None
    }
}

/// Load with URL materialization. With a master key, a stored ciphertext is
/// decrypted into `settings.url`. Legacy plaintext URLs are surfaced as-is so
/// delivery keeps working until the next save encrypts them. Without a key,
/// an encrypted URL yields the masked placeholder so GET never leaks it.
pub async fn load_settings_with_master(
    db: &Database,
    master_key: Option<&[u8; 32]>,
) -> Result<WebhookSettings, StorageError> {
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
    let mut settings: WebhookSettings = serde_json::from_str(raw)
        .map_err(|e| StorageError::Codec(format!("stored webhook settings are invalid: {e}")))?;
    if let Some(ciphertext) = record.optional_bytes("url_secret")? {
        // Masked reads (dashboard GET, validation) must not fail just because
        // the master key is absent or wrong: return the placeholder and let
        // delivery-path callers reject it via validate(). Decryption errors
        // are only fatal when a key was supplied and still fails to decrypt a
        // present ciphertext.
        if master_key.is_none() {
            settings.url = MASKED_URL.to_owned();
            settings.url_secret_present = true;
            return Ok(settings);
        }
        match decrypt_secret(master_key, &SecretContext::webhook_url(), Some(ciphertext)) {
            Ok(Some(plaintext)) => {
                settings.url = plaintext;
                settings.url_secret_present = true;
            }
            Ok(None) => {
                settings.url = MASKED_URL.to_owned();
                settings.url_secret_present = true;
            }
            Err(message) => {
                return Err(StorageError::Invalid(message));
            }
        }
    } else if let Some(legacy) = legacy_plaintext_url(&settings) {
        settings.url = legacy;
        settings.url_secret_present = false;
    }
    Ok(settings)
}

pub async fn save_settings(
    db: &Database,
    settings: &WebhookSettings,
    allow_local: bool,
    master_key: Option<&[u8; 32]>,
) -> Result<bool, StorageError> {
    let mut next = settings.clone();
    next.revision = settings
        .revision
        .checked_add(1)
        .ok_or_else(|| StorageError::Invalid("webhook settings revision overflow".to_owned()))?;
    next.allow_local_snapshot = allow_local;
    // Encrypt the URL at rest. The JSON payload keeps only a legacy marker so
    // older binaries that read the JSON still see a shaped (redacted) value,
    // while the real secret lives in the ciphertext field.
    let ciphertext = if settings.url == MASKED_URL {
        // Keep-existing: re-encrypt is handled inside the write txn by
        // copying the current ciphertext unchanged.
        None
    } else if settings.url.is_empty() {
        None
    } else {
        Some(
            encrypt_secret(master_key, &SecretContext::webhook_url(), &settings.url)
                .map_err(StorageError::Invalid)?
                .ok_or_else(|| StorageError::Invalid("webhook URL is empty".to_owned()))?,
        )
    };
    let keep_existing = settings.url == MASKED_URL;
    next.url = if keep_existing || ciphertext.is_some() {
        format!("{LEGACY_URL_PREFIX}{MASKED_URL}")
    } else {
        String::new()
    };
    next.url_secret_present = ciphertext.is_some() || keep_existing;
    let payload = serde_json::to_string(&next)
        .map_err(|e| StorageError::Codec(format!("webhook settings cannot be encoded: {e}")))?;
    let expected = settings.revision;
    let ciphertext_for_write = ciphertext;
    let master_key_owned = master_key.copied();
    db.write(move |t| {
        let key = SETTINGS_KEY;
        let current = t.get::<Record>(Table::Integrations, key)?;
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
        let mut record = Record::new().with("settings", Field::Text(payload.clone()));
        if keep_existing {
            // Preserve the existing ciphertext (or legacy plaintext marker
            // migrated forward by the caller having supplied the real URL).
            if let Some(existing) = &current
                && let Ok(Some(bytes)) = existing.optional_bytes("url_secret")
            {
                record.insert("url_secret", Field::Bytes(bytes.to_vec()));
            } else if let Some(existing) = &current
                && let Ok(Some(raw)) = existing.optional_text("settings")
                && let Ok(previous) = serde_json::from_str::<WebhookSettings>(raw)
                && let Some(legacy) = legacy_plaintext_url(&previous)
                && legacy != MASKED_URL
            {
                // Legacy plaintext with no ciphertext: migrate it forward
                // encrypted when a master key is available; otherwise keep
                // the marker so a later save can migrate it, without losing
                // the saved URL.
                let mut migrated = next.clone();
                match encrypt_secret(
                    master_key_owned.as_ref(),
                    &SecretContext::webhook_url(),
                    &legacy,
                ) {
                    Ok(Some(bytes)) => {
                        migrated.url = format!("{LEGACY_URL_PREFIX}{MASKED_URL}");
                        let migrated_payload = serde_json::to_string(&migrated).map_err(|e| {
                            StorageError::Codec(format!("webhook settings cannot be encoded: {e}"))
                        })?;
                        record = Record::new()
                            .with("settings", Field::Text(migrated_payload))
                            .with("url_secret", Field::Bytes(bytes));
                    }
                    _ => {
                        migrated.url = format!("{LEGACY_URL_PREFIX}{legacy}");
                        let migrated_payload = serde_json::to_string(&migrated).map_err(|e| {
                            StorageError::Codec(format!("webhook settings cannot be encoded: {e}"))
                        })?;
                        record = Record::new().with("settings", Field::Text(migrated_payload));
                    }
                }
            }
        } else if let Some(bytes) = &ciphertext_for_write {
            record.insert("url_secret", Field::Bytes(bytes.clone()));
        }
        t.put(Table::Integrations, key, &record)?;
        Ok(true)
    })
    .await
}

pub(crate) fn classify_send_error(error: &reqwest::Error) -> &'static str {
    if error.is_connect() {
        "could not connect to the webhook endpoint"
    } else if error.is_timeout() {
        "the webhook endpoint timed out"
    } else if error.is_request() {
        "the webhook request could not be sent"
    } else if error.is_body() || error.is_decode() {
        "the webhook response could not be read"
    } else {
        "the webhook request failed"
    }
}

pub async fn send_payload(
    admin: &crate::state::AdminRuntime,
    runtime: &crate::state::RuntimeState,
    settings: &WebhookSettings,
    payload: Value,
) -> Result<u16, String> {
    let _permit = admin
        .webhook_delivery_in_flight
        .clone()
        .try_acquire_owned()
        .map_err(|_| {
            "webhook delivery capacity is temporarily unavailable; retry shortly".to_owned()
        })?;
    let (url, client) = provider_client(
        &settings.url,
        settings.allow_local_snapshot,
        CONNECT_TIMEOUT,
        REQUEST_TIMEOUT,
        false,
        "exoroute-webhook/1.0",
        runtime.operational_settings().settings.upstream,
    )
    .await?;
    let response = client
        .post(url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("webhook request failed: {}", classify_send_error(&e)))?;
    let status = response.status().as_u16();
    if response.status().is_success() {
        Ok(status)
    } else {
        Err(format!("webhook endpoint returned HTTP {status}"))
    }
}

pub fn dispatch(state: &GatewayRuntime, event: &str, detail: impl Into<String>) {
    let state = state.clone();
    let event = event.to_owned();
    let detail = detail.into();
    let permit = match alert_semaphore().try_acquire_owned() {
        Ok(permit) => permit,
        Err(_) => {
            tracing::warn!(event = %event, "webhook alert dropped: too many concurrent deliveries");
            return;
        }
    };
    tokio::spawn(async move {
        let _permit = permit;
        let settings =
            match load_settings_with_master(state.db(), state.admin.config.master_key.as_ref())
                .await
            {
                Ok(s) => s,
                Err(e) => {
                    tracing::warn!(%e, "could not load webhook settings for alert");
                    return;
                }
            };
        if !settings.wants(&event) {
            return;
        }
        // Delivery policy always comes from the current process config, never
        // from the stored snapshot (which a crafted backup could forge).
        let allow_local = state.admin.config.allow_private_provider_urls;
        if let Err(e) = settings.validate(allow_local) {
            tracing::warn!(%e, "webhook settings are invalid; alert dropped");
            return;
        }
        let mut settings = settings;
        settings.allow_local_snapshot = allow_local;
        let payload = payload_for(&settings, &event, &detail);
        if let Err(e) = send_payload(&state.admin, &state.runtime, &settings, payload).await {
            tracing::warn!(%e, event = %event, "webhook alert delivery failed");
        }
    });
}

fn budget_stage_key(key_id: &str, stage: u64) -> String {
    format!("budget-alert/{key_id}/{stage}")
}
async fn budget_stage_sent(db: &Database, key_id: &str, stage: u64) -> bool {
    let key = budget_stage_key(key_id, stage);
    db.read(move |t| t.get::<Record>(Table::Integrations, &key))
        .await
        .map(|r| r.is_some())
        .unwrap_or(false)
}
async fn record_budget_stage_sent(state: &GatewayRuntime, key_id: &str, stage: u64) -> bool {
    if !state.budget_alert_once(key_id, stage) {
        return false;
    }
    let key = budget_stage_key(key_id, stage);
    state
        .db()
        .write(move |t| {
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

pub async fn check_budget_threshold(state: &GatewayRuntime, key_id: &str) {
    let id = key_id.to_owned();
    let cap = match state
        .db()
        .read(move |t| {
            let Some(record) = t.get::<Record>(Table::ApiKeys, &id)? else {
                return Ok(None);
            };
            record.optional_integer(crate::infra::db::fields::api_key_fields::MAX_COST_MICRO_USD)
        })
        .await
    {
        Ok(Some(cap)) if cap > 0 => cap as u64,
        _ => return,
    };
    if budget_stage_sent(state.db(), key_id, 100).await {
        return;
    }
    let spent =
        crate::infra::db::api_keys::api_key_spent_cost(state.db(), state.telemetry(), key_id).await;
    let percent = spent.saturating_mul(100) / cap;
    let stage = if percent >= 100 {
        100
    } else if percent >= 80 {
        80
    } else {
        return;
    };
    if stage == 80 && budget_stage_sent(state.db(), key_id, 80).await {
        return;
    }
    if record_budget_stage_sent(state, key_id, stage).await {
        dispatch(
            state,
            EVENT_BUDGET_THRESHOLD,
            format!("gateway key {key_id} reached {stage}% of its budget"),
        );
    }
}

/// Webhook-backed alert sink (D-10). Installed once by bootstrap with the
/// composed `GatewayRuntime`; gateway code only emits typed `AlertEvent`s.
pub struct WebhookAlertSink {
    state: GatewayRuntime,
}

impl WebhookAlertSink {
    pub fn new(state: GatewayRuntime) -> Self {
        Self { state }
    }
}

impl crate::state::AlertSink for WebhookAlertSink {
    fn record(&self, event: crate::state::AlertEvent) {
        match event {
            crate::state::AlertEvent::BudgetThreshold { key_id } => {
                let state = self.state.clone();
                tokio::spawn(async move { check_budget_threshold(&state, &key_id).await });
            }
            other => dispatch(&self.state, other.kind(), other.detail()),
        }
    }
}
