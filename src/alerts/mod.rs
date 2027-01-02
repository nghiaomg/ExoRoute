//! Webhook alerts: turns gateway `AlertEvent`s into webhook deliveries.

use std::time::Duration;

use serde_json::{Value, json};

use crate::{
    infra::{
        db::webhooks::{
            EVENT_BUDGET_THRESHOLD, EVENT_QUOTA_LOW, PROVIDER_DISCORD, PROVIDER_TELEGRAM,
            WebhookSettings, budget_stage_sent, claim_quota_alert, load_settings,
            record_budget_stage_sent,
        },
        storage::{Record, Table},
    },
    security::egress::provider_client,
    state::GatewayRuntime,
};

const MAX_DETAIL_BYTES: usize = 512;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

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
    tokio::spawn(async move {
        let settings = match load_settings(state.db()).await {
            Ok(s) => s,
            Err(e) => {
                tracing::warn!(%e, "could not load webhook settings for alert");
                return;
            }
        };
        if !settings.wants(&event) {
            return;
        }
        if let Err(e) = settings.validate(settings.allow_local_snapshot) {
            tracing::warn!(%e, "webhook settings are invalid; alert dropped");
            return;
        }
        let payload = payload_for(&settings, &event, &detail);
        if let Err(e) = send_payload(&state.admin, &state.runtime, &settings, payload).await {
            tracing::warn!(%e, event = %event, "webhook alert delivery failed");
        }
    });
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
    if state.budget_alert_once(key_id, stage)
        && record_budget_stage_sent(state.db(), key_id, stage).await
    {
        dispatch(
            state,
            EVENT_BUDGET_THRESHOLD,
            format!("gateway key {key_id} reached {stage}% of its budget"),
        );
    }
}

/// Alerts once per quota window. The window is only claimed while the alert is
/// wanted, so enabling it later still reports a quota that is already low.
pub async fn alert_quota_low(
    state: &GatewayRuntime,
    key_id: &str,
    quota_id: &str,
    window: i64,
    detail: String,
) {
    match load_settings(state.db()).await {
        Ok(settings) if settings.wants(EVENT_QUOTA_LOW) => {}
        Ok(_) => return,
        Err(error) => {
            tracing::warn!(%error, "could not load webhook settings for alert");
            return;
        }
    }
    match claim_quota_alert(state.db(), key_id, quota_id, window).await {
        Ok(true) => dispatch(state, EVENT_QUOTA_LOW, detail),
        Ok(false) => {}
        Err(error) => tracing::warn!(%error, "could not record the quota alert"),
    }
}

/// Webhook-backed alert sink. Installed once by bootstrap with the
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
            crate::state::AlertEvent::QuotaLow {
                key_id,
                quota_id,
                window,
                detail,
            } => {
                let state = self.state.clone();
                tokio::spawn(async move {
                    alert_quota_low(&state, &key_id, &quota_id, window, detail).await;
                });
            }
            other => dispatch(&self.state, other.kind(), other.detail()),
        }
    }
}
