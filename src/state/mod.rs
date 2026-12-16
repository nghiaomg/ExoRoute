//! Process-local runtime state grouped by lifecycle and lock ownership.
//!
//! `AppState` is the application facade. `AdminRuntime`, `GatewayGates`, and
//! `ProviderRuntime` are the ownership slices; new mutable state belongs in
//! the smallest matching slice rather than as another unrelated AppState
//! field.

use crate::config::provider_catalog::ModelLimitsConfig;
use crate::config::provider_catalog::{
    ModelPricingConfig, ProviderCatalogError, ProvidersYamlConfig,
};
use crate::config::{Config, GatewayResourceLimits, OperationalSettings};
use crate::gateway::continuity::JournalBatch;
use crate::infra::db::OperationalSettingsRecord;
#[cfg(test)]
use crate::infra::db::stores::{ProviderModelStore, ProviderReadStore};
use crate::infra::storage::Database;
use crate::infra::telemetry::Telemetry;
use crate::provider_adapters::ProviderPresetCatalog;
use crate::support::output_styles::{self, OutputStylesSnapshot};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        Arc, RwLock as StdRwLock, Weak,
        atomic::{AtomicBool, AtomicU64, AtomicUsize},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::{Mutex, Notify, OwnedSemaphorePermit, RwLock, Semaphore, watch};

pub mod alerts;
pub mod clock;
pub mod telemetry_sink;
pub(crate) use alerts::{AlertEvent, AlertSink, AlertsCell, NoopAlertSink};
pub(crate) use clock::{Clock, SystemClock};
pub(crate) use telemetry_sink::{TelemetryEvent, TelemetrySink};

mod admin;
mod auth;
mod auth_flows;
pub(crate) mod builder;
mod bundles;
pub(crate) mod catalog;
mod extract;
mod freebuff;
mod gateway;
pub(crate) mod key_portal_sessions;
mod local_rpm;
mod observability;
mod provider_locks;
mod provider_usage;
mod providers;
mod request_live;
mod request_log_record;
mod runtime;
mod runtime_controls;
mod runtime_gates;
mod settings;
pub(crate) use admin::{AdminRuntime, last_used_limiter};
pub(crate) use auth::{
    AdminRequestContext, AdminSession, AdminStepUpProof, AdminStepUpScope,
    MAX_ADMIN_STEP_UP_PROOFS, PendingProviderApiKeyAuthFlow, PendingProviderAuthFlow,
    ProviderApiKeyAuthFlowStatus, ProviderAuthFlowMethod, ProviderAuthFlowStatus,
    admin_token_digest, new_admin_token,
};
pub(crate) use bundles::{CallbackRuntime, LimiterSpec, RestoreRuntime};
pub(crate) use freebuff::{FreebuffSessionCacheEntry, FreebuffSessionRuntime};
pub(crate) use gateway::{
    ComboModelsCacheInner, GatewayGates, GatewayRuntime, MAX_TRACKED_PROVIDER_SEMAPHORES,
    MAX_TRACKED_PROXY_CHECKS, MAX_TRACKED_PROXY_TRAFFIC, ModelSnapshotCache,
    ProxyCheckPermitOutcome, ProxyCheckRecord, ProxyCheckRegistry, ProxyCheckSummary,
    ProxyEndpointCheckOutcome, ProxyTrafficRegistry, ProxyTrafficSample, ProxyTrafficTotals,
};
#[cfg(test)]
use local_rpm::MAX_LOCAL_PROVIDER_RPM_TRACKERS;
pub(crate) use local_rpm::{LocalQuotaSnapshot, LocalQuotaTrackingStatus, ProviderRpmTracker};
pub(crate) use provider_usage::{ProviderUsageCacheEntry, ProviderUsageRuntime};
pub(crate) use providers::{CachedVertexToken, ProviderRuntime, VertexTokenCache};
pub(crate) use request_live::{
    RequestLiveEvent, RequestLiveGuard, RequestLiveRegistry, RequestLiveRow, RequestLiveSnapshot,
};
pub(crate) use request_log_record::RequestLogRecord;
pub(crate) use runtime::RuntimeState;
pub(crate) use runtime_controls::{
    CircuitBreakerRuntimeSettings, CircuitProbePermit, CircuitState, DynamicSemaphore,
    DynamicSemaphorePermit,
};
pub(crate) use settings::SettingsService;

pub(crate) const MAX_ADMIN_ACCESS_TOKENS: usize = 1024;

pub(crate) const MAX_PENDING_PROVIDER_AUTH_FLOWS: usize = 16;
pub(crate) const MAX_PENDING_API_KEY_AUTH_FLOWS: usize = 16;
pub const PROVIDER_API_KEY_AUTH_APPLY_RECOVERY_TIMEOUT: Duration = Duration::from_secs(30);
pub const PROVIDER_AUTH_TERMINAL_FLOW_TTL: Duration = Duration::from_secs(2 * 60);

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ReloadSummary {
    pub reloaded: bool,
    pub provider_count: usize,
    pub overlaid_providers: Vec<String>,
}

#[derive(Clone)]
pub struct AppState {
    pub(crate) admin: AdminRuntime,
    pub(crate) gates: GatewayGates,
    pub(crate) providers: ProviderRuntime,
    runtime: RuntimeState,
    shutdown: watch::Sender<bool>,
    request_live: Arc<RequestLiveRegistry>,
    telemetry: Telemetry,
    continuity_journal: JournalBatch,
    clock: Arc<dyn Clock>,
    alerts: Arc<AlertsCell>,
    process: ProcessStats,
}

#[derive(Clone)]
pub struct ProcessStats {
    started_at: Instant,
    request_count: Arc<AtomicU64>,
}

impl ProcessStats {
    pub fn uptime_seconds(&self) -> u64 {
        self.started_at.elapsed().as_secs()
    }
    pub fn started_at(&self) -> Instant {
        self.started_at
    }
    pub fn request_count_handle(&self) -> &Arc<AtomicU64> {
        &self.request_count
    }
}

impl AppState {
    pub fn config(&self) -> &Arc<Config> {
        &self.admin.config
    }
    pub fn db(&self) -> &Database {
        &self.admin.db
    }
    pub fn runtime(&self) -> &RuntimeState {
        &self.runtime
    }
    pub fn telemetry(&self) -> &Telemetry {
        &self.telemetry
    }
    pub fn clock(&self) -> &Arc<dyn Clock> {
        &self.clock
    }
    pub fn alerts_handle(&self) -> Arc<AlertsCell> {
        self.alerts.clone()
    }
    pub fn alerts(&self) -> &AlertsCell {
        &self.alerts
    }
    pub fn alert(&self, event: AlertEvent) {
        self.alerts.record(event);
    }
    pub fn request_count_handle(&self) -> &Arc<AtomicU64> {
        &self.process.request_count
    }
    pub fn started_at(&self) -> Instant {
        self.process.started_at
    }
    pub fn uptime_seconds(&self) -> u64 {
        self.process.uptime_seconds()
    }
    pub fn process(&self) -> &ProcessStats {
        &self.process
    }
    pub fn telemetry_handle(&self) -> Telemetry {
        self.telemetry.clone()
    }
    pub fn continuity_journal(&self) -> &JournalBatch {
        &self.continuity_journal
    }
    pub fn request_log_retention_notify(&self) -> &Arc<Notify> {
        &self.runtime.request_log_retention_notify
    }
    pub fn provider_deletion_notify(&self) -> &Arc<Notify> {
        &self.admin.provider_deletion_notify
    }
    pub fn upstream_live_count(&self) -> &watch::Sender<usize> {
        &self.gates.upstream_live_count
    }
    pub fn upstream_live_count_initialized(&self) -> &Arc<AtomicBool> {
        &self.gates.upstream_live_count_initialized
    }
    pub fn upstream_live_count_refresh_lock(&self) -> &Arc<Mutex<()>> {
        &self.gates.upstream_live_count_refresh_lock
    }
    pub fn admin_key(&self) -> &Arc<RwLock<Option<String>>> {
        &self.admin.admin_key_handle
    }
    pub fn operational_settings(&self) -> OperationalSettingsRecord {
        self.runtime.operational_settings()
    }
    pub fn gateway_resource_limits(&self) -> GatewayResourceLimits {
        self.runtime.gateway_resource_limits()
    }
    pub fn output_styles(&self) -> OutputStylesSnapshot {
        self.runtime.output_styles()
    }
    pub fn record_output_styles_result(&self, result: crate::support::output_styles::ApplyResult) {
        self.runtime.record_output_styles_result(result)
    }
}

impl AppState {
    #[cfg(test)]
    pub fn new(config: Config, db: Database) -> Self {
        Self::new_with_gateway_resource_limits(config, db, GatewayResourceLimits::default())
    }

    #[cfg(test)]
    pub fn new_with_gateway_resource_limits(
        config: Config,
        db: Database,
        gateway_resource_limits: GatewayResourceLimits,
    ) -> Self {
        let operational_settings = OperationalSettings {
            connect_timeout: config.connect_timeout,
            request_timeout: config.request_timeout,
            stream_idle_timeout: config.stream_idle_timeout,
            circuit_breaker_enabled: config.circuit_breaker_enabled,
            circuit_breaker_threshold: config.circuit_breaker_threshold,
            circuit_breaker_cooldown: config.circuit_breaker_cooldown,
            ..OperationalSettings::default()
        };
        Self::new_with_runtime_settings(
            config,
            db,
            gateway_resource_limits,
            OperationalSettingsRecord {
                settings: operational_settings,
                revision: 0,
                overridden: false,
            },
            Ok(operational_settings),
            OutputStylesSnapshot::default(),
        )
    }

    pub fn new_with_runtime_settings(
        config: Config,
        db: Database,
        gateway_resource_limits: GatewayResourceLimits,
        operational_record: OperationalSettingsRecord,
        operational_env_settings: Result<OperationalSettings, String>,
        output_styles_record: OutputStylesSnapshot,
    ) -> Self {
        AppStateBuilder {
            config: Some(config),
            db: Some(db),
            gateway_resource_limits: Some(gateway_resource_limits),
            operational_record: Some(operational_record),
            operational_env_settings: Some(operational_env_settings),
            output_styles_record: Some(output_styles_record),
            clock: None,
            providers_yaml_path: None,
        }
        .build()
    }
    pub fn builder() -> AppStateBuilder {
        AppStateBuilder::default()
    }
    pub(crate) fn build_with(
        config: Config,
        db: Database,
        gateway_resource_limits: GatewayResourceLimits,
        operational_record: OperationalSettingsRecord,
        operational_env_settings: Result<OperationalSettings, String>,
        output_styles_record: OutputStylesSnapshot,
        clock: Arc<dyn Clock>,
        providers_yaml_path: PathBuf,
    ) -> Self {
        debug_assert!(operational_record.settings.validate().is_ok());
        let operational = operational_record.settings;
        let catalog_config =
            crate::config::provider_catalog::load_providers_yaml(&providers_yaml_path)
                .unwrap_or_else(|error| {
                    tracing::warn!(%error, "ignoring invalid provider catalog at startup");
                    ProvidersYamlConfig::default()
                });
        let provider_presets = Arc::new(StdRwLock::new(catalog::build_preset_catalog(
            &catalog_config,
        )));
        let provider_catalog = Arc::new(StdRwLock::new(catalog_config));
        let password_change_required = config
            .admin_key
            .as_deref()
            .is_some_and(crate::security::password_policy::password_needs_change);
        let config_arc = Arc::new(config);
        let (shutdown, _) = watch::channel(false);
        let telemetry = Telemetry::new(db.clone());
        let started_at = clock::now_instant();
        let gateway_provider_max_concurrency = Arc::new(AtomicUsize::new(
            gateway_resource_limits.provider_max_concurrency,
        ));
        let (upstream_live_count, _rx) = watch::channel(0_usize);
        let runtime = RuntimeState {
            operational_settings: Arc::new(StdRwLock::new(operational_record)),
            operational_env_settings: Arc::new(operational_env_settings),
            operational_settings_update_lock: Arc::new(Mutex::new(())),
            output_styles: Arc::new(StdRwLock::new(output_styles_record)),
            output_styles_update_lock: Arc::new(Mutex::new(())),
            output_styles_metrics: Arc::new(output_styles::Metrics::new()),
            gateway_resource_limits: Arc::new(StdRwLock::new(gateway_resource_limits)),
            gateway_resource_limits_update_lock: Arc::new(Mutex::new(())),
            gateway_provider_max_concurrency: gateway_provider_max_concurrency.clone(),
            request_log_retention_notify: Arc::new(Notify::new()),
        };
        let providers = ProviderRuntime::new(db.clone(), started_at);
        Self {
            admin: AdminRuntime::new(
                db.clone(),
                config_arc.clone(),
                providers_yaml_path.clone(),
                provider_catalog.clone(),
                provider_presets.clone(),
                password_change_required,
                &operational,
            ),
            gates: GatewayGates::new(
                db.clone(),
                &operational,
                &gateway_resource_limits,
                gateway_provider_max_concurrency.clone(),
                runtime.clone(),
                providers.clone(),
            ),
            providers,
            runtime,
            shutdown,
            request_live: Arc::new(RequestLiveRegistry::new()),
            telemetry,
            continuity_journal: JournalBatch::start(db.clone()),
            clock,
            alerts: Arc::new(AlertsCell::new()),
            process: ProcessStats {
                started_at,
                request_count: Arc::new(AtomicU64::new(0)),
            },
        }
    }
}

pub use builder::AppStateBuilder;

#[cfg(test)]
mod tests;
