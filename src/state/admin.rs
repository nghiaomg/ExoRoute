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
    pub(crate) admin_auth_lock: Arc<Mutex<()>>,
    pub(crate) admin_provider_probe_in_flight: Arc<Semaphore>,
    /// Admission bound for the dashboard workspace chat relay: at most 4
    /// concurrent inference turns regardless of how many admin sessions or
    /// tabs are open. Acquired fail-fast (429 when full) by both chat
    /// handlers; the permit lives until the turn completes.
    pub(crate) admin_workspace_chat_in_flight: Arc<Semaphore>,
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
    pub(crate) admin_key_handle: Arc<tokio::sync::RwLock<Option<String>>>,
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
            admin_auth_lock: Arc::new(Mutex::new(())),
            admin_provider_probe_in_flight: Arc::new(Semaphore::new(8)),
            admin_workspace_chat_in_flight: Arc::new(Semaphore::new(4)),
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
