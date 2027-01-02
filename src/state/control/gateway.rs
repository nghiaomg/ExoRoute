//! Gateway admission slice: limiters, bulkheads, caches, cursors, breakers.
//! Owned by `AppState::gates`; gateway handlers take `State<GatewayGates>`.

use super::runtime_controls::{CircuitBreakerRuntimeSettings, CircuitState, DynamicSemaphore};
use crate::config::{GatewayResourceLimits, OperationalSettings};
use crate::infra::storage::Database;
use crate::security::rate_limit::RateLimiter;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, RwLock as StdRwLock};
use std::time::{Duration, Instant};
use tokio::sync::{Mutex, RwLock, Semaphore, watch};

pub(crate) const MAX_TRACKED_PROXY_TRAFFIC: usize = 256;
pub(crate) const MAX_TRACKED_PROXY_CHECKS: usize = 256;
pub(crate) const MAX_TRACKED_PROVIDER_SEMAPHORES: usize = 256;

#[derive(Clone, Copy, Default)]
pub(crate) struct ProxyTrafficTotals {
    pub received_bytes: u64,
    pub sent_bytes: u64,
    pub requests: u64,
    pub elapsed_millis: u64,
    pub last_used: u64,
}

#[derive(Default)]
pub(crate) struct ProxyTrafficRegistry {
    pub entries: HashMap<String, ProxyTrafficTotals>,
    pub clock: u64,
    pub truncated: bool,
}

#[derive(Clone, Debug)]
pub(crate) struct ProxyEndpointCheckOutcome {
    pub live: bool,
}

#[derive(Clone, Debug)]
pub(crate) struct ProxyCheckRecord {
    pub checked_at: u64,
    pub recorded_clock: u64,
    pub results: Vec<ProxyEndpointCheckOutcome>,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct ProxyCheckSummary {
    pub checked_at: u64,
    pub live_count: usize,
    pub unavailable_count: usize,
    pub die_count: usize,
}

#[derive(Default)]
pub(crate) struct ProxyCheckRegistry {
    pub entries: HashMap<String, ProxyCheckRecord>,
    pub in_flight: HashMap<String, Arc<Semaphore>>,
    pub clock: u64,
}

pub(crate) enum ProxyCheckPermitOutcome {
    Acquired(tokio::sync::OwnedSemaphorePermit),
    Busy,
    AtCapacity,
}

pub(crate) struct ProxyTrafficSample {
    pub received_bytes: AtomicU64,
    pub sent_bytes: u64,
    pub started: Instant,
}

const MODEL_SNAPSHOT_TTL: Duration = Duration::from_secs(2);
const MODEL_SNAPSHOT_MAX_ENTRIES: usize = 32;

struct ModelSnapshotEntry {
    epoch: u64,
    stored_at: Instant,
    models: Arc<Vec<Value>>,
}

#[derive(Default)]
pub(crate) struct ModelSnapshotCache {
    entries: RwLock<HashMap<String, ModelSnapshotEntry>>,
}

impl ModelSnapshotCache {
    pub(crate) async fn get(&self, key: &str, epoch: u64) -> Option<Arc<Vec<Value>>> {
        let entries = self.entries.read().await;
        let e = entries.get(key)?;
        (e.epoch == epoch && e.stored_at.elapsed() <= MODEL_SNAPSHOT_TTL)
            .then(|| Arc::clone(&e.models))
    }
    pub(crate) async fn insert(&self, key: String, epoch: u64, models: Arc<Vec<Value>>) {
        let mut entries = self.entries.write().await;
        entries.retain(|_, e| e.epoch == epoch && e.stored_at.elapsed() <= MODEL_SNAPSHOT_TTL);
        if entries.len() >= MODEL_SNAPSHOT_MAX_ENTRIES {
            entries.clear();
        }
        entries.insert(
            key,
            ModelSnapshotEntry {
                epoch,
                stored_at: crate::support::clock::now_instant(),
                models,
            },
        );
    }
}

#[derive(Clone)]
pub(crate) struct GatewayGates {
    pub(crate) db: Database,
    pub(crate) gateway_auth_failure_limiter: Arc<RateLimiter>,
    pub(crate) gateway_key_limiter: Arc<RateLimiter>,
    /// Per-key requests per minute, set on each API key (`rpm`). Its policy is
    /// supplied per check, so a changed limit applies without a restart.
    pub(crate) key_rpm_limiter: Arc<RateLimiter>,
    pub(crate) api_key_last_used_updates: Arc<RateLimiter>,
    pub(crate) provider_key_last_used_updates: Arc<RateLimiter>,
    pub(crate) gateway_in_flight: Arc<DynamicSemaphore>,
    /// Capped keys with a request in flight; see [`BudgetReservation`].
    pub(crate) budget_reservations: Arc<std::sync::Mutex<std::collections::HashSet<String>>>,
    pub(crate) stream_continuity_in_flight: Arc<DynamicSemaphore>,
    pub(crate) gateway_body_processing: Arc<DynamicSemaphore>,
    pub(crate) gateway_sse_processing: Arc<DynamicSemaphore>,
    pub(crate) provider_in_flight: Arc<Mutex<HashMap<String, Arc<DynamicSemaphore>>>>,
    pub(crate) round_robin: Arc<Mutex<HashMap<String, usize>>>,
    pub(crate) proxy_endpoint_cursors: Arc<Mutex<HashMap<String, usize>>>,
    pub(crate) proxy_traffic: Arc<Mutex<ProxyTrafficRegistry>>,
    pub(crate) proxy_checks: Arc<Mutex<ProxyCheckRegistry>>,
    pub(crate) provider_key_cursors: Arc<Mutex<HashMap<String, String>>>,
    pub(crate) circuit_breakers: Arc<std::sync::Mutex<HashMap<String, CircuitState>>>,
    pub(crate) circuit_breaker_settings: Arc<StdRwLock<CircuitBreakerRuntimeSettings>>,
    pub(crate) next_circuit_state_generation: Arc<AtomicU64>,
    pub(crate) stream_cancellations: Arc<StdRwLock<HashMap<String, watch::Sender<bool>>>>,
    pub(crate) next_circuit_probe_id: Arc<AtomicU64>,
    pub(crate) model_snapshots: Arc<ModelSnapshotCache>,
    pub(crate) runtime: crate::state::RuntimeState,
    pub(crate) providers: crate::state::ProviderRuntime,
    pub(crate) upstream_live_count: tokio::sync::watch::Sender<usize>,
    pub(crate) upstream_live_count_initialized: Arc<std::sync::atomic::AtomicBool>,
    pub(crate) upstream_live_count_refresh_lock: Arc<tokio::sync::Mutex<()>>,
    pub(crate) routing_latency: Arc<StdRwLock<HashMap<String, (f64, u64)>>>,
}

impl GatewayGates {
    pub(crate) fn new(
        db: Database,
        operational: &OperationalSettings,
        limits: &GatewayResourceLimits,
        runtime: crate::state::RuntimeState,
        providers: crate::state::ProviderRuntime,
    ) -> Self {
        Self {
            db,
            gateway_auth_failure_limiter: crate::state::LimiterSpec::fixed(
                600,
                60,
                "static gateway authentication failure limiter settings are valid",
            )
            .build(),
            key_rpm_limiter: crate::state::LimiterSpec::fixed(
                1,
                60,
                "static key rpm limiter settings are valid",
            )
            .build(),
            gateway_key_limiter: crate::state::LimiterSpec::TokenBucket {
                capacity: operational.gateway_key_capacity,
                refill_tokens: operational.gateway_key_refill_tokens,
                refill_interval: operational.gateway_key_refill_interval,
                what: "validated gateway key limiter settings are valid",
            }
            .build(),
            api_key_last_used_updates: crate::state::LimiterSpec::fixed(
                1,
                60,
                "API key last-used limiter settings are valid",
            )
            .build(),
            provider_key_last_used_updates: crate::state::LimiterSpec::fixed(
                1,
                60,
                "provider key last-used limiter settings are valid",
            )
            .build(),
            gateway_in_flight: Arc::new(DynamicSemaphore::new(operational.gateway_max_in_flight)),
            budget_reservations: Arc::new(std::sync::Mutex::new(std::collections::HashSet::new())),
            stream_continuity_in_flight: Arc::new(DynamicSemaphore::new(
                limits.stream_continuity_max_concurrency,
            )),
            gateway_body_processing: Arc::new(DynamicSemaphore::new(
                limits.gateway_body_processing_concurrency,
            )),
            gateway_sse_processing: Arc::new(DynamicSemaphore::new(
                limits.gateway_body_processing_concurrency,
            )),
            provider_in_flight: Arc::new(Mutex::new(HashMap::new())),
            round_robin: Arc::new(Mutex::new(HashMap::new())),
            proxy_endpoint_cursors: Arc::new(Mutex::new(HashMap::new())),
            proxy_traffic: Arc::new(Mutex::new(ProxyTrafficRegistry::default())),
            proxy_checks: Arc::new(Mutex::new(ProxyCheckRegistry::default())),
            provider_key_cursors: Arc::new(Mutex::new(HashMap::new())),
            circuit_breakers: Arc::new(std::sync::Mutex::new(HashMap::new())),
            circuit_breaker_settings: Arc::new(StdRwLock::new(CircuitBreakerRuntimeSettings {
                failure_threshold: operational.circuit_breaker_threshold,
                cooldown: operational.circuit_breaker_cooldown,
            })),
            next_circuit_state_generation: Arc::new(AtomicU64::new(1)),
            stream_cancellations: Arc::new(StdRwLock::new(HashMap::new())),
            next_circuit_probe_id: Arc::new(AtomicU64::new(1)),
            model_snapshots: Arc::new(ModelSnapshotCache::default()),
            runtime,
            providers,
            upstream_live_count: tokio::sync::watch::channel(0_usize).0,
            upstream_live_count_initialized: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            upstream_live_count_refresh_lock: Arc::new(tokio::sync::Mutex::new(())),
            routing_latency: Arc::new(StdRwLock::new(HashMap::new())),
        }
    }
    pub(crate) fn record_routing_latency(&self, key: &str, latency_ms: u64) {
        const ALPHA: f64 = 0.2;
        const MAX_KEYS: usize = 4096;
        let sample = latency_ms.min(u32::MAX as u64) as f64;
        let mut samples = self
            .routing_latency
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match samples.get_mut(key) {
            Some((ewma, count)) => {
                *ewma += ALPHA * (sample - *ewma);
                *count = count.saturating_add(1);
            }
            None => {
                if samples.len() >= MAX_KEYS {
                    return;
                }
                samples.insert(key.to_owned(), (sample, 1));
            }
        }
    }
    pub(crate) fn routing_latency(&self, key: &str) -> Option<f64> {
        self.routing_latency
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(key)
            .map(|(ewma, _)| *ewma)
    }
}

/// Composition bundle for the gateway pipeline and middleware (S-08/D-01).
/// Handlers extract this slice; background continuity workers clone it
/// instead of the whole `AppState`. Construction happens only in
/// `AppState::build_with` (the composition root).
#[derive(Clone)]
pub(crate) struct GatewayRuntime {
    pub(crate) admin: crate::state::AdminRuntime,
    pub(crate) gates: GatewayGates,
    pub(crate) runtime: crate::state::RuntimeState,
    pub(crate) telemetry: crate::infra::telemetry::Telemetry,
    pub(crate) journal: crate::gateway::continuity::JournalBatch,
    pub(crate) shutdown: watch::Sender<bool>,
    pub(crate) request_live: Arc<crate::state::RequestLiveRegistry>,
    pub(crate) alerts: Arc<crate::state::AlertsCell>,
    pub(crate) process: crate::state::ProcessStats,
}

impl GatewayRuntime {
    pub fn db(&self) -> &Database {
        &self.gates.db
    }
    pub fn telemetry(&self) -> &crate::infra::telemetry::Telemetry {
        &self.telemetry
    }
    pub fn services(&self) -> crate::provider_adapters::AdapterServices {
        crate::provider_adapters::AdapterServices::from_slices(&self.admin, &self.gates)
    }
    pub fn config(&self) -> &Arc<crate::config::Config> {
        &self.admin.config
    }
    pub fn operational_settings(&self) -> crate::infra::db::OperationalSettingsRecord {
        self.runtime.operational_settings()
    }
    #[cfg(test)]
    pub fn gateway_resource_limits(&self) -> GatewayResourceLimits {
        self.runtime.gateway_resource_limits()
    }
    pub fn output_styles(&self) -> crate::support::output_styles::OutputStylesSnapshot {
        self.runtime.output_styles()
    }
    pub fn record_output_styles_result(&self, result: crate::support::output_styles::ApplyResult) {
        self.runtime.record_output_styles_result(result)
    }
    pub fn shutdown_receiver(&self) -> watch::Receiver<bool> {
        self.shutdown.subscribe()
    }
    pub fn provider_deletion_notify(&self) -> &Arc<tokio::sync::Notify> {
        &self.admin.provider_deletion_notify
    }
    pub fn budget_alert_once(&self, key_id: &str, stage: u64) -> bool {
        let key = format!("{key_id}\u{0}{stage}");
        let mut alerts = self
            .admin
            .budget_alerts
            .write()
            .unwrap_or_else(|p| p.into_inner());
        if alerts.len() >= 8_192 {
            return false;
        }
        alerts.insert(key)
    }
    pub fn alert(&self, event: crate::state::AlertEvent) {
        self.alerts.record(event);
    }
    pub fn continuity_journal(&self) -> &crate::gateway::continuity::JournalBatch {
        &self.journal
    }
    pub fn resolve_model_pricing(
        &self,
        provider_id: &str,
        adapter_id: &str,
        model_id: &str,
    ) -> Option<crate::config::provider_catalog::ModelPricingConfig> {
        self.admin
            .resolve_model_pricing(provider_id, adapter_id, model_id)
    }
    pub fn enqueue_request_log(&self, record: crate::state::RequestLogRecord) {
        self.telemetry.enqueue_request_log(record);
    }
    pub fn record_api_key_usage(&self, api_key_id: String) {
        self.telemetry.record_api_key_usage(api_key_id);
    }
    pub fn providers_yaml_snapshot(&self) -> crate::config::provider_catalog::ProvidersYamlConfig {
        self.admin.providers_yaml_snapshot()
    }
    pub fn routing_latency(&self, key: &str) -> Option<f64> {
        self.gates.routing_latency(key)
    }
    pub fn record_routing_latency(&self, key: &str, latency_ms: u64) {
        self.gates.record_routing_latency(key, latency_ms);
    }
    pub async fn register_stream_cancellation(&self, run_id: &str) -> watch::Receiver<bool> {
        self.gates.register_stream_cancellation(run_id).await
    }
    pub fn remove_stream_cancellation(&self, run_id: &str) {
        self.gates.remove_stream_cancellation(run_id);
    }
    pub(crate) fn begin_request_live(
        &self,
        request_id: &str,
        route_alias: &str,
        model: &str,
        client_protocol: &str,
        api_key_id: Option<&str>,
    ) -> crate::state::RequestLiveGuard {
        self.request_live
            .start(request_id, route_alias, model, client_protocol, api_key_id)
    }
}

/// Exclusive use of a spend-capped key for one request. The cost of a request
/// is known only after the upstream answers, so a capped key admits one
/// request at a time: the remaining budget belongs to that request, and
/// parallel requests cannot all pass the budget check together. Dropping the
/// guard, when the response body ends or the client disconnects, releases the key.
pub(crate) struct BudgetReservation {
    reservations: Arc<std::sync::Mutex<std::collections::HashSet<String>>>,
    key_id: String,
}

impl BudgetReservation {
    /// `None` when another request already holds this key.
    pub(crate) fn acquire(
        reservations: &Arc<std::sync::Mutex<std::collections::HashSet<String>>>,
        key_id: &str,
    ) -> Option<Self> {
        let mut held = reservations
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if !held.insert(key_id.to_owned()) {
            return None;
        }
        Some(Self {
            reservations: Arc::clone(reservations),
            key_id: key_id.to_owned(),
        })
    }
}

impl Drop for BudgetReservation {
    fn drop(&mut self) {
        self.reservations
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(&self.key_id);
    }
}
