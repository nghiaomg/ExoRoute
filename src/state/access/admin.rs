//! Admin dashboard runtime slice (sessions, proofs, limiters, auth flows).
//! Owned by `AppState::admin`; handlers take `State<AdminRuntime>` via FromRef.

use super::auth::{
    AdminSession, AdminStepUpProof, PendingProviderApiKeyAuthFlow, PendingProviderAuthFlow,
};
use crate::config::OperationalSettings;
use crate::infra::storage::Database;
use crate::security::rate_limit::RateLimiter;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{
    Arc,
    atomic::{AtomicBool, AtomicU16},
};
use tokio::sync::{Mutex, RwLock, Semaphore};

pub(crate) const MAX_ADMIN_UPSTREAM_EVENT_STREAMS: usize = 8;

/// Credential endpoints whose refusals are counted, as fixed metric labels.
pub(crate) const AUTH_FLOWS: [&str; 4] = ["login", "reauth", "password_change", "key_portal_login"];
/// Refusal kinds, keyed by HTTP status: 401, 429, 403 and 415.
pub(crate) const AUTH_REFUSAL_REASONS: [&str; 4] = [
    "invalid_credentials",
    "rate_limited",
    "cross_origin",
    "unsupported_media_type",
];
/// Minimum seconds between two refusal log lines, across all flows.
const AUTH_REFUSAL_LOG_INTERVAL_SECONDS: u64 = 5;
/// Failed credential attempts, across all clients, counted per window.
const GLOBAL_FAILURE_WINDOW_SECONDS: u64 = 60;
/// Failures per window above which every login waits before it is checked.
/// This slows a distributed guessing run without refusing any client.
pub(crate) const GLOBAL_FAILURE_SLOWDOWN_THRESHOLD: u64 = 30;

/// Counts refusals of the credential endpoints. Both indexes are fixed sets,
/// so the counters and the metric labels stay bounded.
#[derive(Default)]
pub(crate) struct AuthRefusalCounters {
    counts: [[std::sync::atomic::AtomicU64; AUTH_REFUSAL_REASONS.len()]; AUTH_FLOWS.len()],
    last_logged_at: std::sync::atomic::AtomicU64,
    failure_window_started_at: std::sync::atomic::AtomicU64,
    failures_in_window: std::sync::atomic::AtomicU64,
}

impl AuthRefusalCounters {
    /// Counts one failed credential attempt toward the global window.
    pub(crate) fn note_global_failure(&self, now_seconds: u64) {
        use std::sync::atomic::Ordering;
        let started = self.failure_window_started_at.load(Ordering::Relaxed);
        if now_seconds.saturating_sub(started) >= GLOBAL_FAILURE_WINDOW_SECONDS
            && self
                .failure_window_started_at
                .compare_exchange(started, now_seconds, Ordering::Relaxed, Ordering::Relaxed)
                .is_ok()
        {
            self.failures_in_window.store(0, Ordering::Relaxed);
        }
        self.failures_in_window.fetch_add(1, Ordering::Relaxed);
    }

    /// Whether the global failure count is high enough that logins should wait.
    pub(crate) fn slowdown_active(&self, now_seconds: u64) -> bool {
        use std::sync::atomic::Ordering;
        let started = self.failure_window_started_at.load(Ordering::Relaxed);
        now_seconds.saturating_sub(started) < GLOBAL_FAILURE_WINDOW_SECONDS
            && self.failures_in_window.load(Ordering::Relaxed) >= GLOBAL_FAILURE_SLOWDOWN_THRESHOLD
    }

    /// Counts one refusal. Returns true when this refusal may be logged; log
    /// lines are limited to one per interval.
    pub(crate) fn record(&self, flow: usize, reason: usize, now_seconds: u64) -> bool {
        use std::sync::atomic::Ordering;
        self.counts[flow][reason].fetch_add(1, Ordering::Relaxed);
        let last = self.last_logged_at.load(Ordering::Relaxed);
        now_seconds.saturating_sub(last) >= AUTH_REFUSAL_LOG_INTERVAL_SECONDS
            && self
                .last_logged_at
                .compare_exchange(last, now_seconds, Ordering::Relaxed, Ordering::Relaxed)
                .is_ok()
    }

    /// Prometheus exposition lines for the refusal counters.
    pub(crate) fn render(&self) -> String {
        use std::sync::atomic::Ordering;
        let mut out = String::from(
            "# HELP exoroute_admin_auth_refusals_total Refused credential requests by endpoint flow and reason.\n# TYPE exoroute_admin_auth_refusals_total counter\n",
        );
        for (flow_index, flow) in AUTH_FLOWS.iter().enumerate() {
            for (reason_index, reason) in AUTH_REFUSAL_REASONS.iter().enumerate() {
                let value = self.counts[flow_index][reason_index].load(Ordering::Relaxed);
                out.push_str(&format!(
                    "exoroute_admin_auth_refusals_total{{flow=\"{flow}\",reason=\"{reason}\"}} {value}\n"
                ));
            }
        }
        out
    }
}

#[derive(Clone)]
pub(crate) struct AdminRuntime {
    pub(crate) db: Database,
    pub(crate) config: Arc<crate::config::Config>,
    pub(crate) providers_yaml_path: PathBuf,
    pub(crate) provider_catalog:
        Arc<std::sync::RwLock<crate::config::provider_catalog::ProvidersYamlConfig>>,
    pub(crate) provider_presets:
        Arc<std::sync::RwLock<crate::provider_adapters::ProviderPresetCatalog>>,
    pub(crate) admin_sessions: Arc<RwLock<HashMap<[u8; 32], AdminSession>>>,
    pub(crate) admin_step_up_proofs: Arc<RwLock<HashMap<[u8; 32], AdminStepUpProof>>>,
    pub(crate) admin_password_change_required: Arc<AtomicBool>,
    pub(crate) admin_login_limiter: Arc<RateLimiter>,
    pub(crate) key_portal_login_limiter: Arc<RateLimiter>,
    pub(crate) admin_refresh_limiter: Arc<RateLimiter>,
    pub(crate) admin_login_in_flight: Arc<Semaphore>,
    /// Logins and password changes allowed to wait for a permit above.
    pub(crate) admin_login_waiters: Arc<Semaphore>,
    pub(crate) auth_refusals: Arc<AuthRefusalCounters>,
    pub(crate) admin_auth_lock: Arc<Mutex<()>>,
    pub(crate) admin_provider_probe_in_flight: Arc<Semaphore>,
    pub(crate) admin_database_import_in_flight: Arc<Semaphore>,
    pub(crate) admin_database_export_in_flight: Arc<Semaphore>,
    pub(crate) admin_provider_usage_in_flight: Arc<Semaphore>,
    pub(crate) webhook_delivery_in_flight: Arc<Semaphore>,
    pub(crate) provider_deletion_notify: Arc<tokio::sync::Notify>,
    pub(crate) webhook_test_limiter: Arc<RateLimiter>,
    pub(crate) admin_api_limiter: Arc<RateLimiter>,
    pub(crate) admin_auth_failure_limiter: Arc<RateLimiter>,
    pub(crate) admin_upstream_event_streams: Arc<Semaphore>,
    pub(crate) provider_auth_flows: Arc<Mutex<HashMap<String, PendingProviderAuthFlow>>>,
    pub(crate) provider_auth_callback_started: Arc<AtomicBool>,
    pub(crate) provider_auth_callback_lock: Arc<Mutex<()>>,
    pub(crate) provider_api_key_auth_flows:
        Arc<Mutex<HashMap<String, PendingProviderApiKeyAuthFlow>>>,
    pub(crate) provider_api_key_auth_callback_started: Arc<AtomicBool>,
    pub(crate) provider_api_key_auth_callback_port: Arc<AtomicU16>,
    pub(crate) provider_api_key_auth_callback_lock: Arc<Mutex<()>>,
    pub(crate) budget_alerts: Arc<std::sync::RwLock<std::collections::HashSet<String>>>,
    pub(crate) key_portal_revoked: Arc<std::sync::RwLock<HashMap<String, u64>>>,
    /// Where the next expired-revocation sweep resumes; see `sweep_expired_revocations`.
    pub(crate) key_portal_revocation_cursor: Arc<std::sync::Mutex<Option<String>>>,
    pub(crate) admin_key_handle: Arc<tokio::sync::RwLock<Option<String>>>,
    /// The process alert sink, shared with the gateway.
    pub(crate) alerts: Arc<crate::state::AlertsCell>,
}

impl AdminRuntime {
    pub(crate) fn new(
        db: Database,
        config: Arc<crate::config::Config>,
        providers_yaml_path: PathBuf,
        provider_catalog: Arc<
            std::sync::RwLock<crate::config::provider_catalog::ProvidersYamlConfig>,
        >,
        provider_presets: Arc<std::sync::RwLock<crate::provider_adapters::ProviderPresetCatalog>>,
        password_change_required: bool,
        operational: &OperationalSettings,
    ) -> Self {
        Self {
            admin_key_handle: Arc::new(tokio::sync::RwLock::new(config.admin_key.clone())),
            db,
            config,
            alerts: Arc::new(crate::state::AlertsCell::new()),
            providers_yaml_path,
            provider_catalog,
            provider_presets,
            admin_sessions: Arc::new(RwLock::new(HashMap::new())),
            admin_step_up_proofs: Arc::new(RwLock::new(HashMap::new())),
            admin_password_change_required: Arc::new(AtomicBool::new(password_change_required)),
            admin_login_limiter: crate::state::LimiterSpec::bucket(
                5,
                1,
                30,
                "static admin login limiter settings are valid",
            )
            .build(),
            key_portal_login_limiter: crate::state::LimiterSpec::bucket(
                5,
                1,
                30,
                "static key portal login limiter settings are valid",
            )
            .build(),
            admin_refresh_limiter: crate::state::LimiterSpec::bucket(
                60,
                1,
                2,
                "static admin refresh limiter settings are valid",
            )
            .build(),
            admin_login_in_flight: Arc::new(Semaphore::new(4)),
            admin_login_waiters: Arc::new(Semaphore::new(64)),
            auth_refusals: Arc::new(AuthRefusalCounters::default()),
            admin_auth_lock: Arc::new(Mutex::new(())),
            admin_provider_probe_in_flight: Arc::new(Semaphore::new(8)),
            admin_database_import_in_flight: Arc::new(Semaphore::new(1)),
            admin_database_export_in_flight: Arc::new(Semaphore::new(1)),
            admin_provider_usage_in_flight: Arc::new(Semaphore::new(4)),
            webhook_delivery_in_flight: Arc::new(Semaphore::new(4)),
            provider_deletion_notify: Arc::new(tokio::sync::Notify::new()),
            webhook_test_limiter: crate::state::LimiterSpec::fixed(
                10,
                60,
                "static webhook test limiter settings are valid",
            )
            .build(),
            admin_api_limiter: crate::state::LimiterSpec::FixedWindow {
                max_requests: operational.admin_api_max_requests,
                window: operational.admin_api_window,
                what: "validated admin API limiter settings are valid",
            }
            .build(),
            admin_auth_failure_limiter: crate::state::LimiterSpec::fixed(
                60,
                60,
                "static admin authentication failure limiter settings are valid",
            )
            .build(),
            admin_upstream_event_streams: Arc::new(Semaphore::new(
                MAX_ADMIN_UPSTREAM_EVENT_STREAMS,
            )),
            provider_auth_flows: Arc::new(Mutex::new(HashMap::new())),
            provider_auth_callback_started: Arc::new(AtomicBool::new(false)),
            provider_auth_callback_lock: Arc::new(Mutex::new(())),
            provider_api_key_auth_flows: Arc::new(Mutex::new(HashMap::new())),
            provider_api_key_auth_callback_started: Arc::new(AtomicBool::new(false)),
            provider_api_key_auth_callback_port: Arc::new(AtomicU16::new(0)),
            provider_api_key_auth_callback_lock: Arc::new(Mutex::new(())),
            budget_alerts: Arc::new(std::sync::RwLock::new(std::collections::HashSet::new())),
            key_portal_revoked: Arc::new(std::sync::RwLock::new(HashMap::new())),
            key_portal_revocation_cursor: Arc::new(std::sync::Mutex::new(None)),
        }
    }
}

impl AdminRuntime {
    pub fn providers_yaml_snapshot(&self) -> crate::config::provider_catalog::ProvidersYamlConfig {
        self.provider_catalog
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .clone()
    }
    pub fn provider_presets_snapshot(&self) -> crate::provider_adapters::ProviderPresetCatalog {
        self.provider_presets
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .clone()
    }
    pub fn provider_presets_default_models(&self, id: &str, adapter_id: &str) -> Vec<String> {
        self.provider_presets_snapshot()
            .all()
            .iter()
            .find(|preset| preset.id == id || preset.adapter_id == adapter_id)
            .map(|preset| preset.default_models.clone())
            .unwrap_or_default()
    }
    pub fn resolve_model_pricing(
        &self,
        provider_id: &str,
        adapter_id: &str,
        model_id: &str,
    ) -> Option<crate::config::provider_catalog::ModelPricingConfig> {
        let catalog = self
            .provider_catalog
            .read()
            .unwrap_or_else(|p| p.into_inner());
        crate::config::provider_catalog::find_model_override(
            &catalog,
            provider_id,
            adapter_id,
            model_id,
        )
        .and_then(|o| o.pricing)
    }
    pub fn reload_provider_presets(
        &self,
    ) -> Result<crate::state::ReloadSummary, crate::config::provider_catalog::ProviderCatalogError>
    {
        let next = crate::config::provider_catalog::load_providers_yaml(&self.providers_yaml_path)?;
        let overlaid = crate::provider_adapters::ProviderPresetCatalog::built_in()
            .with_model_overlay(|id, adapter_id, base_models| {
                next.overlay_for(id, adapter_id)
                    .map(|overlay| {
                        crate::config::provider_catalog::merge_provider_models(
                            base_models,
                            Some(overlay),
                        )
                    })
                    .unwrap_or_else(|| base_models.to_vec())
            });
        let summary = crate::state::ReloadSummary {
            reloaded: true,
            provider_count: overlaid.all().len(),
            overlaid_providers: next.overlaid_provider_ids(),
        };
        *self
            .provider_presets
            .write()
            .unwrap_or_else(|p| p.into_inner()) = overlaid;
        *self
            .provider_catalog
            .write()
            .unwrap_or_else(|p| p.into_inner()) = next;
        Ok(summary)
    }
}
