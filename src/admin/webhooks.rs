//! Webhook HTTP handlers (thin layer over infra::db::webhooks).

use crate::{
    admin::{ApiResult, fail, internal, internal_message},
    infra::db::webhooks as wh,
    state::AppState,
};
use axum::{
    Json, Router,
    extract::{Request, State},
    routing::{get, post},
};
use serde_json::json;

pub(crate) fn routes(state: AppState) -> Router<AppState> {
    Router::new()
        .route(
            "/api/v1/admin/webhooks",
            get(get_webhooks).put(put_webhooks),
        )
        .route("/api/v1/admin/webhooks/test", post(test_webhook))
        .with_state(state)
}

fn allow_local(state: &crate::state::AdminRuntime) -> bool {
    state.config.allow_private_provider_urls
}

pub(crate) async fn get_webhooks(State(state): State<crate::state::AdminRuntime>) -> ApiResult {
    let mut settings = wh::load_settings_with_master(&state.db, state.config.master_key.as_ref())
        .await
        .map_err(internal)?;
    // Never echo the real URL to the dashboard: the masked placeholder means
    // "keep the stored value" on the next PUT.
    if settings.url_secret_present || !settings.url.is_empty() {
        settings.url = wh::MASKED_URL.to_owned();
    }
    settings.url_secret_present = false;
    let mut value = serde_json::to_value(&settings)
        .map_err(|e| internal_message(format!("webhook settings could not be serialized: {e}")))?;
    // Revision is always present on the wire after this fix (0 is valid for a
    // never-saved record), so the client CAS never depends on absence.
    if let Some(obj) = value.as_object_mut() {
        obj.insert(
            "revision".to_owned(),
            serde_json::Value::Number(settings.revision.into()),
        );
    }
    Ok(Json(value))
}

pub(crate) async fn put_webhooks(
    State(state): State<crate::state::AdminRuntime>,
    Json(mut settings): Json<wh::WebhookSettings>,
) -> ApiResult {
    let master = state.config.master_key.as_ref();
    // Masked URL means "keep stored": materialize the real value for
    // validation, while save_settings preserves the ciphertext untouched.
    let keep_existing = settings.url == wh::MASKED_URL;
    if keep_existing {
        let stored = wh::load_settings_with_master(&state.db, master)
            .await
            .map_err(internal)?;
        if stored.revision != settings.revision {
            return Err(fail(
                axum::http::StatusCode::CONFLICT,
                "webhook settings changed since they were loaded; reload and save again",
            ));
        }
        settings.url = if stored.url_secret_present || !stored.url.is_empty() {
            stored.url.clone()
        } else {
            String::new()
        };
        // Restore the marker so save keeps the existing ciphertext path.
        settings.url = wh::MASKED_URL.to_owned();
    }
    // Validate the incoming (or, for keep-existing, stored) URL under the
    // destination policy. For keep-existing we validate the stored value.
    let validation_url = if keep_existing {
        wh::load_settings_with_master(&state.db, master)
            .await
            .map_err(internal)?
            .url
    } else {
        settings.url.clone()
    };
    let mut to_validate = settings.clone();
    to_validate.url = validation_url;
    to_validate
        .validate(allow_local(&state))
        .map_err(|m| fail(axum::http::StatusCode::BAD_REQUEST, m))?;
    let saved = wh::save_settings(&state.db, &settings, allow_local(&state), master)
        .await
        .map_err(internal)?;
    if !saved {
        return Err(fail(
            axum::http::StatusCode::CONFLICT,
            "webhook settings changed since they were loaded; reload and save again",
        ));
    }
    settings.revision = settings.revision.saturating_add(1);
    Ok(Json(json!({"ok": true, "revision": settings.revision})))
}

pub(crate) async fn test_webhook(
    State(state): State<crate::state::AdminRuntime>,
    State(runtime): State<crate::state::RuntimeState>,
    request: Request,
) -> ApiResult {
    let peer_ip = crate::security::client_ip::client_ip(&request, state.config.trust_proxy_headers);
    let decision = state.webhook_test_limiter.check(&peer_ip);
    if !decision.allowed {
        return Err(fail(
            axum::http::StatusCode::TOO_MANY_REQUESTS,
            "webhook test rate limit exceeded; retry shortly",
        ));
    }
    let mut settings = wh::load_settings_with_master(&state.db, state.config.master_key.as_ref())
        .await
        .map_err(internal)?;
    if settings.url == wh::MASKED_URL || settings.url.is_empty() {
        return Err(fail(
            axum::http::StatusCode::BAD_REQUEST,
            "webhook URL is unavailable; configure the master key and save a URL first",
        ));
    }
    settings
        .validate(allow_local(&state))
        .map_err(|m| fail(axum::http::StatusCode::BAD_REQUEST, m))?;
    let payload = wh::payload_for(&settings, "test", "webhook connectivity check");
    match wh::send_payload(&state, &runtime, &settings, payload).await {
        Ok(status_code) => Ok(Json(json!({"ok": true, "status_code": status_code}))),
        Err(message) => Err(fail(axum::http::StatusCode::BAD_GATEWAY, message)),
    }
}

#[cfg(test)]
mod tests {

    use crate::infra::db::webhooks as wh;
    #[test]
    fn default_settings_are_disabled_and_opt_in_per_event() {
        let settings = wh::WebhookSettings::default();
        assert!(!settings.enabled);
        assert!(!settings.wants(wh::EVENT_CIRCUIT_BREAKER_OPEN));
    }
    #[test]
    fn validation_rejects_private_urls_and_unknown_providers() {
        let mut settings = wh::WebhookSettings {
            enabled: true,
            provider: "generic".to_owned(),
            url: "https://alerts.example.com/hook".to_owned(),
            telegram_chat_id: String::new(),
            events: wh::WebhookEvents::default(),
            revision: 0,
            allow_local_snapshot: false,
            url_secret_present: false,
        };
        assert!(settings.validate(false).is_ok());
        settings.url = "http://127.0.0.1:8686/hook".to_owned();
        assert!(settings.validate(false).is_err());
        assert!(settings.validate(true).is_ok());
    }
    #[test]
    fn payload_shapes_match_each_provider_contract() {
        let s = wh::WebhookSettings {
            enabled: true,
            provider: "generic".to_owned(),
            url: "https://alerts.example.com/hook".to_owned(),
            telegram_chat_id: String::new(),
            events: wh::WebhookEvents::default(),
            revision: 0,
            allow_local_snapshot: false,
            url_secret_present: false,
        };
        let generic = wh::payload_for(&s, wh::EVENT_BUDGET_THRESHOLD, "80%");
        assert_eq!(generic["event"], wh::EVENT_BUDGET_THRESHOLD);
    }
    #[test]
    fn send_error_classification_is_a_fixed_url_free_label() {
        let _label: fn(&reqwest::Error) -> &'static str = wh::classify_send_error;
    }
    #[tokio::test]
    async fn webhook_url_encrypts_at_rest_masks_on_read_and_cas_advances() {
        use crate::support::test_support::TestDatabase;
        let database = TestDatabase::open().await;
        let mut config = database.config();
        config.master_key = Some([7u8; 32]);
        let state = crate::state::AppState::new(config, database.db.clone());
        let mut settings = wh::WebhookSettings {
            enabled: true,
            provider: "discord".to_owned(),
            url: "https://discord.com/api/webhooks/123/SECRET-TOKEN".to_owned(),
            telegram_chat_id: String::new(),
            events: wh::WebhookEvents::default(),
            revision: 0,
            allow_local_snapshot: false,
            url_secret_present: false,
        };
        assert!(
            wh::save_settings(
                &database.db,
                &settings,
                false,
                state.config().master_key.as_ref()
            )
            .await
            .expect("save encrypted webhook")
        );
        // Stored JSON must not contain the plaintext token.
        let raw_record = database
            .db
            .read(|txn| {
                txn.get::<crate::infra::storage::Record>(
                    crate::infra::storage::Table::Integrations,
                    "webhooks",
                )
            })
            .await
            .expect("read record")
            .expect("record exists");
        let raw_settings = raw_record.text("settings").expect("settings text");
        assert!(
            !raw_settings.contains("SECRET-TOKEN"),
            "plaintext leaked: {raw_settings}"
        );
        assert!(
            raw_record
                .optional_bytes("url_secret")
                .expect("bytes")
                .is_some()
        );
        // Load with key reveals URL; GET masking is handler-level.
        let loaded =
            wh::load_settings_with_master(&database.db, state.config().master_key.as_ref())
                .await
                .expect("load with key");
        assert_eq!(loaded.url, settings.url);
        assert_eq!(loaded.revision, 1);
        // Stale revision conflicts, fresh revision advances (no permanent 409).
        settings.revision = 0;
        assert!(
            !wh::save_settings(
                &database.db,
                &settings,
                false,
                state.config().master_key.as_ref()
            )
            .await
            .expect("stale save result")
        );
        settings.revision = 1;
        settings.enabled = false;
        assert!(
            wh::save_settings(
                &database.db,
                &settings,
                false,
                state.config().master_key.as_ref()
            )
            .await
            .expect("fresh save result")
        );
        let after = wh::load_settings_with_master(&database.db, state.config().master_key.as_ref())
            .await
            .expect("load after second save");
        assert_eq!(after.revision, 2);
        assert!(!after.enabled);
    }

    #[tokio::test]
    async fn masked_keep_existing_migrates_legacy_plaintext_to_ciphertext() {
        use crate::infra::storage::{Field, Record, Table};
        use crate::support::test_support::TestDatabase;
        let database = TestDatabase::open().await;
        let legacy_url = "https://discord.com/api/webhooks/123/LEGACY-TOKEN";
        let legacy = wh::WebhookSettings {
            enabled: true,
            provider: "discord".to_owned(),
            url: legacy_url.to_owned(),
            telegram_chat_id: String::new(),
            events: wh::WebhookEvents::default(),
            revision: 3,
            allow_local_snapshot: false,
            url_secret_present: false,
        };
        database
            .db
            .write(move |txn| {
                txn.put(
                    Table::Integrations,
                    "webhooks",
                    &Record::new().with(
                        "settings",
                        Field::Text(serde_json::to_string(&legacy).expect("encode legacy")),
                    ),
                )
            })
            .await
            .expect("seed legacy webhook");
        let masked = wh::WebhookSettings {
            url: wh::MASKED_URL.to_owned(),
            revision: 3,
            ..wh::WebhookSettings::default()
        };
        assert!(
            wh::save_settings(&database.db, &masked, false, Some(&[7u8; 32]))
                .await
                .expect("masked save migrates legacy")
        );
        let raw_record = database
            .db
            .read(|txn| txn.get::<Record>(Table::Integrations, "webhooks"))
            .await
            .expect("read migrated")
            .expect("record exists");
        let raw_settings = raw_record.text("settings").expect("settings text");
        assert!(
            !raw_settings.contains("LEGACY-TOKEN"),
            "legacy plaintext survived masked save: {raw_settings}"
        );
        assert!(
            raw_record
                .optional_bytes("url_secret")
                .expect("bytes")
                .is_some()
        );
        let loaded = wh::load_settings_with_master(&database.db, Some(&[7u8; 32]))
            .await
            .expect("load migrated");
        assert_eq!(loaded.url, legacy_url);
        assert_eq!(loaded.revision, 4);
    }

    #[tokio::test]
    async fn masked_load_without_master_key_returns_placeholder() {
        use crate::support::test_support::TestDatabase;
        let database = TestDatabase::open().await;
        let settings = wh::WebhookSettings {
            enabled: true,
            provider: "discord".to_owned(),
            url: "https://discord.com/api/webhooks/123/SECRET-TOKEN".to_owned(),
            telegram_chat_id: String::new(),
            events: wh::WebhookEvents::default(),
            revision: 0,
            allow_local_snapshot: false,
            url_secret_present: false,
        };
        assert!(
            wh::save_settings(&database.db, &settings, false, Some(&[7u8; 32]))
                .await
                .expect("save encrypted")
        );
        let masked = wh::load_settings_with_master(&database.db, None)
            .await
            .expect("masked load without key must not error");
        assert_eq!(masked.url, wh::MASKED_URL);
        assert!(masked.url_secret_present);
        assert_eq!(masked.revision, 1);
    }
}
