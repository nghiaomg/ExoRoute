//! Per-key provider usage fetching: API-key decrypt + upstream call, OAuth
//! account usage, and local-meter rendering, with cache/TTL handling.

use super::super::keys::unix_time_millis;
use super::super::usage::{ProviderUsageAccountView, ProviderUsageKey};
use crate::infra::db::quota_history;
use crate::provider_adapters;
use crate::security::{SecretContext, decrypt_secret};
use crate::state::{AdminRuntime, AlertEvent, GatewayGates};
use crate::support::clock::now_instant;
use serde_json::{Value, json};
use std::time::Duration;

pub(in crate::admin::providers) async fn provider_api_key_usage_for_key(
    state: &AdminRuntime,
    gates: &GatewayGates,
    adapter_id: &str,
    base_url: &str,
    encrypted_secret: Vec<u8>,
    key: ProviderUsageKey,
    force: bool,
) -> ProviderUsageAccountView {
    if provider_adapters::capabilities(adapter_id)
        .is_some_and(|capabilities| capabilities.local_usage_meter)
    {
        return provider_local_meter_for_key(state, key).await;
    }
    let disabled = !key.enabled;
    if key.invalid {
        return cached_usage_view(
            gates,
            key,
            if disabled {
                "disabled"
            } else {
                "reauth_required"
            },
            Some(if disabled {
                "This provider key is disabled.".to_owned()
            } else {
                "This provider key is marked invalid.".to_owned()
            }),
        )
        .await;
    }

    // Serialize quota refreshes for the same key so concurrent dashboard reads
    // reuse one upstream response; dropping the future releases this RAII guard.
    let lock = gates.providers.provider_usage_lock(&key.id).await;
    let _usage_guard = lock.lock().await;
    let cache_epoch = gates.providers.provider_usage_cache_epoch();
    let previous = gates.providers.cached_provider_usage(&key.id).await;
    let now = now_instant();
    if !force && let Some(entry) = previous.as_ref() {
        let cache_ttl = provider_usage_cache_ttl(adapter_id);
        if entry.snapshot.is_some()
            && entry.last_error.is_none()
            && entry
                .fetched_at
                .is_some_and(|fetched| now.saturating_duration_since(fetched) < cache_ttl)
        {
            return usage_view(
                &key,
                entry,
                if disabled { "disabled" } else { "fresh" },
                disabled.then(|| "This provider key is disabled.".to_owned()),
            );
        }
        if entry.last_error.is_some()
            && now.saturating_duration_since(entry.last_attempt_at) < Duration::from_secs(30)
        {
            return cached_usage_view(
                gates,
                key,
                if disabled { "disabled" } else { "" },
                disabled.then(|| "This provider key is disabled.".to_owned()),
            )
            .await;
        }
    }

    let _permit = match state
        .admin_provider_usage_in_flight
        .clone()
        .acquire_owned()
        .await
    {
        Ok(permit) => permit,
        Err(_) => {
            return cached_usage_view(
                gates,
                key,
                "",
                Some("Usage checks are temporarily unavailable.".to_owned()),
            )
            .await;
        }
    };
    let attempted_at = now_instant();
    // An empty/missing stored secret is its own condition; never hand it to
    // decrypt_secret, whose legacy branch would misreport it as a corrupt
    // credential and point at the master key.
    let result = if encrypted_secret.is_empty() {
        Err("provider API key is empty".to_owned())
    } else {
        match decrypt_secret(
            state.config.master_key.as_ref(),
            &SecretContext::provider_key(&key.id),
            Some(&encrypted_secret),
        ) {
            Ok(Some(credential)) => match provider_adapters::adapter(adapter_id) {
                Some(adapter)
                    if provider_adapters::capabilities(adapter_id)
                        .is_some_and(|caps| caps.api_key_usage) =>
                {
                    adapter
                        .fetch_api_key_usage(
                            &crate::provider_adapters::AdapterServices::from_slices(state, gates),
                            base_url,
                            &credential,
                        )
                        .await
                }
                _ => Err("provider adapter does not support API-key usage limits".to_owned()),
            },
            Ok(None) => Err("provider API key is empty".to_owned()),
            Err(_) => {
                Err("could not decrypt provider credentials; check EXOROUTE_MASTER_KEY".to_owned())
            }
        }
    };
    match result {
        Ok(snapshot) => {
            let fetched_at_ms = unix_time_millis();
            // A snapshot that cannot be serialized is a failed fetch, not a
            // fresh one: caching it as fresh with an empty snapshot would
            // hide the failure until the TTL path happened to refetch.
            let snapshot = match serde_json::to_value(snapshot) {
                Ok(value) => Some(value),
                Err(error) => {
                    let message = format!("provider usage snapshot could not be encoded: {error}");
                    let entry = crate::state::ProviderUsageCacheEntry {
                        provider_id: key.provider_id.clone(),
                        snapshot: previous.as_ref().and_then(|entry| entry.snapshot.clone()),
                        fetched_at_ms: previous.as_ref().and_then(|entry| entry.fetched_at_ms),
                        fetched_at: previous.as_ref().and_then(|entry| entry.fetched_at),
                        last_attempt_at: attempted_at,
                        last_error: Some(message.clone()),
                    };
                    gates
                        .providers
                        .cache_provider_usage(key.id.clone(), entry.clone(), cache_epoch)
                        .await;
                    return usage_view(
                        &key,
                        &entry,
                        if disabled {
                            "disabled"
                        } else if entry.snapshot.is_some() {
                            "stale"
                        } else {
                            "unavailable"
                        },
                        Some(if disabled {
                            "This provider key is disabled.".to_owned()
                        } else {
                            message
                        }),
                    );
                }
            };
            let entry = crate::state::ProviderUsageCacheEntry {
                provider_id: key.provider_id.clone(),
                snapshot,
                fetched_at_ms: Some(fetched_at_ms),
                fetched_at: Some(attempted_at),
                last_attempt_at: attempted_at,
                last_error: None,
            };
            gates
                .providers
                .cache_provider_usage(key.id.clone(), entry.clone(), cache_epoch)
                .await;
            remember_reading(state, &key.id, entry.snapshot.as_ref()).await;
            usage_view(
                &key,
                &entry,
                if disabled { "disabled" } else { "fresh" },
                disabled.then(|| "This provider key is disabled.".to_owned()),
            )
        }
        Err(error) => {
            let needs_reauth = error.contains("rejected this API key");
            let entry = crate::state::ProviderUsageCacheEntry {
                provider_id: key.provider_id.clone(),
                snapshot: previous.as_ref().and_then(|entry| entry.snapshot.clone()),
                fetched_at_ms: previous.as_ref().and_then(|entry| entry.fetched_at_ms),
                fetched_at: previous.as_ref().and_then(|entry| entry.fetched_at),
                last_attempt_at: attempted_at,
                last_error: Some(error.clone()),
            };
            gates
                .providers
                .cache_provider_usage(key.id.clone(), entry.clone(), cache_epoch)
                .await;
            let status = if disabled {
                "disabled"
            } else if needs_reauth {
                "reauth_required"
            } else if entry.snapshot.is_some() {
                "stale"
            } else {
                "unavailable"
            };
            usage_view(
                &key,
                &entry,
                status,
                Some(if disabled {
                    "This provider key is disabled.".to_owned()
                } else {
                    error
                }),
            )
        }
    }
}

/// Adds a fresh reading to the key's history. The reading is still served when
/// it cannot be saved.
async fn remember_reading(state: &AdminRuntime, key_id: &str, snapshot: Option<&Value>) {
    let Some(snapshot) = snapshot else {
        return;
    };
    let minute = crate::support::clock::unix_minutes();
    if let Err(error) = quota_history::record(&state.db, key_id, snapshot, minute).await {
        tracing::warn!(%error, key_id, "could not save quota history");
    }
    for event in low_quota_alerts(key_id, snapshot, minute) {
        state.alerts.record(event);
    }
}

const QUOTA_LOW_PERCENT: f64 = 10.0;

pub(super) fn low_quota_alerts(key_id: &str, snapshot: &Value, minute: i64) -> Vec<AlertEvent> {
    let Some(quotas) = snapshot.get("quotas").and_then(Value::as_array) else {
        return Vec::new();
    };
    quotas
        .iter()
        .filter(|quota| quota.get("uncapped").and_then(Value::as_bool) != Some(true))
        .filter_map(|quota| {
            let remaining = quota.get("remaining_percent")?.as_f64()?;
            if remaining >= QUOTA_LOW_PERCENT {
                return None;
            }
            let quota_id = quota.get("id")?.as_str()?.to_owned();
            let label = quota.get("label")?.as_str()?;
            // Without a reported reset, one alert per day.
            let window = quota
                .get("reset_at")
                .and_then(Value::as_i64)
                .unwrap_or(minute / (24 * 60));
            Some(AlertEvent::QuotaLow {
                key_id: key_id.to_owned(),
                detail: format!(
                    "provider key {key_id} has {remaining:.0}% of its {label} quota left"
                ),
                quota_id,
                window,
            })
        })
        .collect()
}

pub(in crate::admin::providers) async fn provider_usage_for_key(
    state: &AdminRuntime,
    gates: &GatewayGates,
    adapter_id: &str,
    key: ProviderUsageKey,
    force: bool,
) -> ProviderUsageAccountView {
    if provider_adapters::capabilities(adapter_id)
        .is_some_and(|capabilities| capabilities.local_usage_meter)
    {
        return provider_local_meter_for_key(state, key).await;
    }
    let disabled = !key.enabled;
    if key.invalid {
        return cached_usage_view(
            gates,
            key,
            if disabled {
                "disabled"
            } else {
                "reauth_required"
            },
            Some(if disabled {
                "This provider account is disabled.".to_owned()
            } else {
                "OpenAI Codex account needs to be reconnected.".to_owned()
            }),
        )
        .await;
    }

    let lock = gates.providers.provider_usage_lock(&key.id).await;
    let _usage_guard = lock.lock().await;
    let cache_epoch = gates.providers.provider_usage_cache_epoch();
    let previous = gates.providers.cached_provider_usage(&key.id).await;
    let now = now_instant();
    if !force && let Some(entry) = previous.as_ref() {
        let cache_ttl = provider_usage_cache_ttl(adapter_id);
        if entry.snapshot.is_some()
            && entry.last_error.is_none()
            && entry
                .fetched_at
                .is_some_and(|fetched| now.saturating_duration_since(fetched) < cache_ttl)
        {
            return usage_view(
                &key,
                entry,
                if disabled { "disabled" } else { "fresh" },
                disabled
                    .then(|| "This provider account is disabled.".to_owned())
                    .or_else(|| entry.last_error.clone()),
            );
        }
        if entry.last_error.is_some()
            && now.saturating_duration_since(entry.last_attempt_at) < Duration::from_secs(30)
        {
            return cached_usage_view(
                gates,
                key,
                if disabled { "disabled" } else { "" },
                disabled.then(|| "This provider account is disabled.".to_owned()),
            )
            .await;
        }
    }

    let _permit = match state
        .admin_provider_usage_in_flight
        .clone()
        .acquire_owned()
        .await
    {
        Ok(permit) => permit,
        Err(_) => {
            return cached_usage_view(
                gates,
                key,
                "",
                Some("Usage checks are temporarily unavailable.".to_owned()),
            )
            .await;
        }
    };
    let result = match provider_adapters::adapter(adapter_id) {
        Some(adapter)
            if provider_adapters::capabilities(adapter_id)
                .is_some_and(|caps| caps.usage_limits) =>
        {
            adapter
                .fetch_oauth_usage(
                    &crate::provider_adapters::AdapterServices::from_slices(state, gates),
                    &key.id,
                )
                .await
        }
        _ => Err("provider adapter does not support usage limits".to_owned()),
    };
    let attempted_at = now_instant();
    match result {
        Ok(snapshot) => {
            let fetched_at_ms = unix_time_millis();
            // A snapshot that cannot be serialized is a failed fetch, not a
            // fresh one: caching it as fresh with an empty snapshot would
            // hide the failure until the TTL path happened to refetch.
            let snapshot = match serde_json::to_value(snapshot) {
                Ok(value) => Some(value),
                Err(error) => {
                    let message = format!("provider usage snapshot could not be encoded: {error}");
                    let entry = crate::state::ProviderUsageCacheEntry {
                        provider_id: key.provider_id.clone(),
                        snapshot: previous.as_ref().and_then(|entry| entry.snapshot.clone()),
                        fetched_at_ms: previous.as_ref().and_then(|entry| entry.fetched_at_ms),
                        fetched_at: previous.as_ref().and_then(|entry| entry.fetched_at),
                        last_attempt_at: attempted_at,
                        last_error: Some(message.clone()),
                    };
                    gates
                        .providers
                        .cache_provider_usage(key.id.clone(), entry.clone(), cache_epoch)
                        .await;
                    return usage_view(
                        &key,
                        &entry,
                        if disabled {
                            "disabled"
                        } else if entry.snapshot.is_some() {
                            "stale"
                        } else {
                            "unavailable"
                        },
                        Some(if disabled {
                            "This provider account is disabled.".to_owned()
                        } else {
                            message
                        }),
                    );
                }
            };
            let entry = crate::state::ProviderUsageCacheEntry {
                provider_id: key.provider_id.clone(),
                snapshot,
                fetched_at_ms: Some(fetched_at_ms),
                fetched_at: Some(attempted_at),
                last_attempt_at: attempted_at,
                last_error: None,
            };
            gates
                .providers
                .cache_provider_usage(key.id.clone(), entry.clone(), cache_epoch)
                .await;
            remember_reading(state, &key.id, entry.snapshot.as_ref()).await;
            usage_view(
                &key,
                &entry,
                if disabled { "disabled" } else { "fresh" },
                disabled.then(|| "This provider account is disabled.".to_owned()),
            )
        }
        Err(error) => {
            let needs_reauth =
                error.contains("reconnected") || error.contains("reconnect the account");
            let entry = crate::state::ProviderUsageCacheEntry {
                provider_id: key.provider_id.clone(),
                snapshot: previous.as_ref().and_then(|entry| entry.snapshot.clone()),
                fetched_at_ms: previous.as_ref().and_then(|entry| entry.fetched_at_ms),
                fetched_at: previous.as_ref().and_then(|entry| entry.fetched_at),
                last_attempt_at: attempted_at,
                last_error: Some(error.clone()),
            };
            gates
                .providers
                .cache_provider_usage(key.id.clone(), entry.clone(), cache_epoch)
                .await;
            let status = if disabled {
                "disabled"
            } else if needs_reauth {
                "reauth_required"
            } else if entry.snapshot.is_some() {
                "stale"
            } else {
                "unavailable"
            };
            usage_view(
                &key,
                &entry,
                status,
                Some(if disabled {
                    "This provider account is disabled.".to_owned()
                } else {
                    error
                }),
            )
        }
    }
}

pub(in crate::admin::providers) async fn provider_local_meter_for_key(
    state: &AdminRuntime,
    key: ProviderUsageKey,
) -> ProviderUsageAccountView {
    let (mut local_meter, meter_error) =
        match crate::infra::telemetry::provider_usage_meter_snapshot(&state.db, &key.id).await {
            Ok(value) => (value, None),
            Err(_) => (
                json!({
                    "source": "exoroute_local_meter",
                    "status": "unknown",
                    "windows": {}
                }),
                Some("Local cost meter is temporarily unavailable.".to_owned()),
            ),
        };
    let meter_status = local_meter.get("status").and_then(Value::as_str);
    let meter_read_ok = meter_error.is_none();
    let status = if !key.enabled {
        "disabled"
    } else if key.invalid {
        "reauth_required"
    } else if meter_error.is_some() {
        "unknown"
    } else {
        match meter_status {
            Some("fresh") => "fresh",
            Some("stale") => "stale",
            Some("partial") => "partial",
            Some("unknown") => "unknown",
            _ => "unknown",
        }
    };
    if let Some(object) = local_meter.as_object_mut() {
        object.insert(
            "budget_usd".to_owned(),
            json!({
                "5h": key.usage_budget_5h_micros.map(|value| value as f64 / 1_000_000.0),
                "7d": key.usage_budget_7d_micros.map(|value| value as f64 / 1_000_000.0),
                "30d": key.usage_budget_30d_micros.map(|value| value as f64 / 1_000_000.0),
            }),
        );
        object.insert(
            "credential_type".to_owned(),
            Value::String(key.credential_type.to_owned()),
        );
    }
    let message = if key.invalid {
        Some("Cline account must be reconnected.".to_owned())
    } else {
        meter_error
    };
    ProviderUsageAccountView {
        key_id: key.id,
        name: key.name,
        status,
        snapshot: None,
        provider_quota: json!({
            "status": "unsupported",
            "source": "cline_api",
            "message": "Cline does not publish a public quota API."
        }),
        local_meter: Some(local_meter),
        fetched_at_ms: meter_read_ok.then(unix_time_millis),
        message,
    }
}

pub(in crate::admin::providers) async fn cached_usage_view(
    gates: &GatewayGates,
    key: ProviderUsageKey,
    fallback_status: &'static str,
    message: Option<String>,
) -> ProviderUsageAccountView {
    match gates.providers.cached_provider_usage(&key.id).await {
        Some(entry) => {
            let status = if fallback_status.is_empty() {
                if entry.snapshot.is_some() {
                    "stale"
                } else {
                    "unavailable"
                }
            } else {
                fallback_status
            };
            usage_view(
                &key,
                &entry,
                status,
                message.or_else(|| entry.last_error.clone()),
            )
        }
        None => ProviderUsageAccountView {
            key_id: key.id,
            name: key.name,
            status: if fallback_status.is_empty() {
                "unavailable"
            } else {
                fallback_status
            },
            snapshot: None,
            provider_quota: json!({
                "status": "unknown",
                "source": "upstream",
                "message": "No upstream quota snapshot is available."
            }),
            local_meter: None,
            fetched_at_ms: None,
            message,
        },
    }
}

fn usage_view(
    key: &ProviderUsageKey,
    entry: &crate::state::ProviderUsageCacheEntry,
    status: &'static str,
    message: Option<String>,
) -> ProviderUsageAccountView {
    ProviderUsageAccountView {
        key_id: key.id.clone(),
        name: key.name.clone(),
        status,
        snapshot: entry.snapshot.clone(),
        provider_quota: json!({
            "status": if entry.snapshot.is_some() { "available" } else { "unknown" },
            "source": "upstream",
            "snapshot": entry.snapshot.clone()
        }),
        local_meter: None,
        fetched_at_ms: entry.fetched_at_ms,
        message,
    }
}

fn provider_usage_cache_ttl(adapter_id: &str) -> Duration {
    if matches!(
        adapter_id,
        provider_adapters::OPENCODE_GO_ADAPTER_ID | provider_adapters::ANTIGRAVITY_ADAPTER_ID
    ) {
        Duration::from_secs(60)
    } else {
        Duration::from_secs(5 * 60)
    }
}
