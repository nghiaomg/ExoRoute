//! Adapter-facing service bundle (I-03): what an adapter may touch.
//!
//! Adapters receive `&AdapterServices` instead of `&AppState`. The bundle
//! carries only the handles adapter code actually uses: the database, the
//! resolved runtime configuration, and the provider runtime slice (cache,
//! locks, clients). Everything else (admin sessions, gateway gates,
//! telemetry writer) is unreachable from an adapter by construction.

use crate::config::Config;
use crate::infra::storage::Database;
use crate::state::clock::shared_now_instant;
use crate::state::{Clock, ProviderRuntime, RuntimeState};
use std::sync::Arc;

#[derive(Clone)]
pub struct AdapterServices {
    pub db: Database,
    pub config: Arc<Config>,
    pub runtime: RuntimeState,
    pub providers: ProviderRuntime,
    pub clock: Arc<dyn Clock>,
    pub probe_permit: Arc<tokio::sync::Semaphore>,
    pub alerts: Arc<crate::state::AlertsCell>,
}

impl AdapterServices {
    /// Records one local-quota attempt for `provider_id` (the RPM tracker
    /// the gateway consults for `local_quota_tracking` adapters).
    pub async fn antigravity_quota_is_blocked(
        &self,
        provider_id: &str,
        credential_id: &str,
        model: &str,
    ) -> bool {
        self.providers
            .provider_usage
            .antigravity_quota_is_blocked(provider_id, credential_id, model)
            .await
    }
    pub async fn record_antigravity_quota_rejection(
        &self,
        provider_id: &str,
        credential_id: &str,
        model: &str,
        retry_after: Option<std::time::Duration>,
    ) {
        self.providers
            .provider_usage
            .record_antigravity_quota_rejection(provider_id, credential_id, model, retry_after)
            .await
    }
    pub async fn clear_antigravity_quota_breaker(
        &self,
        provider_id: &str,
        credential_id: &str,
        model: &str,
    ) {
        self.providers
            .provider_usage
            .clear_antigravity_quota_breaker(provider_id, credential_id, model)
            .await
    }
    pub async fn record_local_quota_attempt(&self, provider_id: &str) -> bool {
        self.providers
            .local_provider_rpm_tracker
            .lock()
            .await
            .record(provider_id, shared_now_instant())
    }

    pub fn alert(&self, event: crate::state::AlertEvent) {
        self.alerts.record(event);
    }
    pub fn operational_settings(&self) -> crate::infra::db::OperationalSettingsRecord {
        *self
            .runtime
            .operational_settings
            .read()
            .unwrap_or_else(|p| p.into_inner())
    }
}

impl AdapterServices {
    pub fn from_slices(
        admin: &crate::state::AdminRuntime,
        gates: &crate::state::GatewayGates,
    ) -> Self {
        Self {
            db: admin.db.clone(),
            config: admin.config.clone(),
            runtime: gates.runtime.clone(),
            providers: gates.providers.clone(),
            clock: std::sync::Arc::new(crate::state::SystemClock),
            probe_permit: admin.admin_provider_probe_in_flight.clone(),
            alerts: Arc::new(crate::state::AlertsCell::new()),
        }
    }
    pub fn from_app_state(state: &crate::state::AppState) -> Self {
        Self {
            db: state.db().clone(),
            config: state.config().clone(),
            runtime: state.runtime().clone(),
            providers: state.providers.clone(),
            clock: state.clock().clone(),
            probe_permit: state.admin.admin_provider_probe_in_flight.clone(),
            alerts: state.alerts_handle(),
        }
    }
    pub async fn codex_refresh_lock(
        &self,
        credential_id: &str,
    ) -> std::sync::Arc<tokio::sync::Mutex<()>> {
        self.providers.codex_refresh_lock(credential_id).await
    }
    pub fn codex_account_save_lock(&self) -> std::sync::Arc<tokio::sync::Mutex<()>> {
        self.providers.codex_account_save_lock()
    }
    pub async fn provider_refresh_lock(
        &self,
        credential_id: &str,
    ) -> std::sync::Arc<tokio::sync::Mutex<()>> {
        self.codex_refresh_lock(credential_id).await
    }
    pub async fn freebuff_session_lock(
        &self,
        key: [u8; 32],
    ) -> std::sync::Arc<tokio::sync::Mutex<()>> {
        self.providers.freebuff_session_lock(key).await
    }
    pub async fn cached_freebuff_session(
        &self,
        key: [u8; 32],
    ) -> Option<crate::state::FreebuffSessionCacheEntry> {
        self.providers.cached_freebuff_session(key).await
    }
    pub async fn cache_freebuff_session(
        &self,
        key: [u8; 32],
        entry: crate::state::FreebuffSessionCacheEntry,
    ) {
        self.providers.cache_freebuff_session(key, entry).await
    }
    pub async fn invalidate_freebuff_session(&self, key: [u8; 32]) {
        self.providers.invalidate_freebuff_session(key).await
    }
}
