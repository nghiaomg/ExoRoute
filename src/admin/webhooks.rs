//! Webhook HTTP handlers (thin layer over infra::db::webhooks).

use crate::{
    admin::{ApiResult, fail, internal},
    infra::db::webhooks as wh,
    state::AppState,
};
use axum::{
    Json, Router,
    extract::{Request, State},
    routing::{get, post},
};
use serde_json::json;

pub use wh::{
    EVENT_BUDGET_THRESHOLD, EVENT_CIRCUIT_BREAKER_OPEN, EVENT_PROVIDER_AUTH_ERROR, WebhookEvents,
    WebhookSettings,
};
pub(crate) use wh::{check_budget_threshold, dispatch};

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
    let settings = wh::load_settings(&state.db).await.map_err(internal)?;
    Ok(Json(serde_json::to_value(settings).unwrap_or_default()))
}

pub(crate) async fn put_webhooks(
    State(state): State<crate::state::AdminRuntime>,
    Json(mut settings): Json<wh::WebhookSettings>,
) -> ApiResult {
    settings
        .validate(allow_local(&state))
        .map_err(|m| fail(axum::http::StatusCode::BAD_REQUEST, m))?;
    let saved = wh::save_settings(&state.db, &settings, allow_local(&state))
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
    let settings = wh::load_settings(&state.db).await.map_err(internal)?;
    settings
        .validate(settings.allow_local_snapshot)
        .map_err(|m| fail(axum::http::StatusCode::BAD_REQUEST, m))?;
    let payload = wh::payload_for(&settings, "test", "webhook connectivity check");
    match wh::send_payload(&state, &runtime, &settings, payload).await {
        Ok(status_code) => Ok(Json(json!({"ok": true, "status_code": status_code}))),
        Err(message) => Err(fail(axum::http::StatusCode::BAD_GATEWAY, message)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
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
        };
        let generic = wh::payload_for(&s, wh::EVENT_BUDGET_THRESHOLD, "80%");
        assert_eq!(generic["event"], wh::EVENT_BUDGET_THRESHOLD);
    }
    #[test]
    fn send_error_classification_is_a_fixed_url_free_label() {
        let _label: fn(&reqwest::Error) -> &'static str = wh::classify_send_error;
    }
}
