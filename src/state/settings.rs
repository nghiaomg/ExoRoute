use super::AppState;
use crate::state::{CircuitBreakerRuntimeSettings, RuntimeState};
use crate::{
    config::{GatewayResourceLimits, OperationalSettings},
    infra::db::OperationalSettingsRecord,
    infra::storage::StorageError,
    security::rate_limit::RateLimitPolicy,
    support::output_styles::{self, ApplyResult, OutputStyleSelection, OutputStylesSnapshot},
};
use std::{sync::atomic::Ordering, time::Instant};

impl RuntimeState {
    pub fn gateway_resource_limits(&self) -> GatewayResourceLimits {
        *self
            .gateway_resource_limits
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
    pub fn operational_settings(&self) -> OperationalSettingsRecord {
        *self
            .operational_settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
    pub fn output_styles(&self) -> OutputStylesSnapshot {
        self.output_styles
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }
    pub fn record_output_styles_result(&self, result: ApplyResult) {
        self.output_styles_metrics.record(result);
    }
}

impl SettingsService {
    pub async fn save_output_styles(
        &self,
        styles: Vec<OutputStyleSelection>,
        expected_revision: i64,
        overridden: bool,
    ) -> Result<Option<OutputStylesSnapshot>, StorageError> {
        let styles = output_styles::validate_styles(&styles).map_err(StorageError::Invalid)?;
        let state = self.clone();
        let db = state.admin.db.clone();
        crate::infra::db::settings_service::commit_and_publish(
            state.runtime.output_styles_update_lock.clone(),
            async move {
                crate::infra::db::save_output_styles(&db, styles, expected_revision, overridden)
                    .await
            },
            move |snapshot| state.apply_output_styles(snapshot.clone()),
        )
        .await
    }

    pub(crate) fn apply_output_styles(&self, snapshot: OutputStylesSnapshot) {
        debug_assert!(output_styles::validate_styles(&snapshot.styles).is_ok());
        *self
            .runtime
            .output_styles
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = snapshot;
    }

    pub async fn save_operational_settings(
        &self,
        settings: OperationalSettings,
        expected_revision: i64,
        overridden: bool,
    ) -> Result<Option<OperationalSettingsRecord>, StorageError> {
        settings
            .validate()
            .map_err(|m| StorageError::Invalid(m.to_owned()))?;
        let state = self.clone();
        let db = state.admin.db.clone();
        let result = crate::infra::db::settings_service::commit_and_publish(
            state.runtime.operational_settings_update_lock.clone(),
            async move {
                let revision = crate::infra::db::save_operational_settings(
                    &db,
                    settings,
                    expected_revision,
                    overridden,
                )
                .await?;
                Ok(revision.map(|revision| OperationalSettingsRecord {
                    settings,
                    revision,
                    overridden,
                }))
            },
            move |record| state.apply_operational_settings(*record),
        )
        .await?;
        Ok(result)
    }

    pub(crate) fn spawn_gateway_resource_limits_update(
        &self,
        limits: GatewayResourceLimits,
        update_guard: tokio::sync::OwnedMutexGuard<()>,
    ) -> tokio::task::JoinHandle<Result<(), StorageError>> {
        let state = self.clone();
        let db = state.admin.db.clone();
        tokio::spawn(async move {
            let _guard = update_guard;
            crate::infra::db::save_gateway_resource_limits(&db, limits).await?;
            state.apply_gateway_resource_limits(limits);
            Ok(())
        })
    }

    pub(crate) fn apply_operational_settings(&self, record: OperationalSettingsRecord) {
        debug_assert!(record.settings.validate().is_ok());
        let mut active = self
            .runtime
            .operational_settings
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let previous = active.settings;
        let next = record.settings;
        if previous.admin_api_max_requests != next.admin_api_max_requests
            || previous.admin_api_window != next.admin_api_window
        {
            self.admin
                .admin_api_limiter
                .reconfigure(RateLimitPolicy::FixedWindow {
                    max_requests: next.admin_api_max_requests,
                    window: next.admin_api_window,
                });
        }
        if previous.gateway_key_capacity != next.gateway_key_capacity
            || previous.gateway_key_refill_tokens != next.gateway_key_refill_tokens
            || previous.gateway_key_refill_interval != next.gateway_key_refill_interval
        {
            self.gates
                .gateway_key_limiter
                .reconfigure(RateLimitPolicy::TokenBucket {
                    capacity: next.gateway_key_capacity,
                    refill_tokens: next.gateway_key_refill_tokens,
                    refill_interval: next.gateway_key_refill_interval,
                });
        }
        self.gates
            .gateway_in_flight
            .set_limit(next.gateway_max_in_flight);
        let breaker_settings = CircuitBreakerRuntimeSettings {
            failure_threshold: next.circuit_breaker_threshold,
            cooldown: next.circuit_breaker_cooldown,
        };
        *self
            .gates
            .circuit_breaker_settings
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = breaker_settings;
        let now = crate::state::clock::now_instant();
        let mut breakers = self
            .gates
            .circuit_breakers
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        for circuit in breakers.values_mut() {
            if circuit.open_until.is_some() {
                let opened_at = circuit.opened_at.unwrap_or(now);
                circuit.opened_at = Some(opened_at);
                circuit.open_until = opened_at.checked_add(next.circuit_breaker_cooldown);
            }
        }
        drop(breakers);
        *active = record;
        drop(active);
        self.log_runtime_registry_sizes();
        self.retention_notify.notify_one();
    }

    /// Periodically surfaces the size of the runtime registries that grow with
    /// traffic so a leak pattern (entries that should have been reaped) is
    /// visible in the logs instead of silently accumulating. Uses try-lock so
    /// the synchronous settings path never blocks on a busy registry.
    fn log_runtime_registry_sizes(&self) {
        let provider_auth_flows = match self.admin.provider_auth_flows.try_lock() {
            Ok(flows) => flows.len(),
            Err(_) => return,
        };
        let stream_cancellations = self
            .gates
            .stream_cancellations
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .len();
        let circuit_breakers = self
            .gates
            .circuit_breakers
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .len();
        tracing::debug!(
            provider_auth_flows,
            stream_cancellations,
            circuit_breakers,
            "runtime registry sizes after operational settings update"
        );
    }

    /// Applies validated limits atomically for new work. Existing permits are
    /// allowed to finish; reductions stop new admissions until slots are free.
    /// Callers validate first and serialize this with database updates.
    pub(crate) fn apply_gateway_resource_limits(&self, limits: GatewayResourceLimits) {
        debug_assert!(limits.validate().is_ok());
        let mut active = self
            .runtime
            .gateway_resource_limits
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        self.gates
            .gateway_body_processing
            .set_limit(limits.gateway_body_processing_concurrency);
        self.gates
            .gateway_sse_processing
            .set_limit(limits.gateway_body_processing_concurrency);
        self.gates
            .stream_continuity_in_flight
            .set_limit(limits.stream_continuity_max_concurrency);
        self.runtime
            .gateway_provider_max_concurrency
            .store(limits.provider_max_concurrency, Ordering::Release);
        *active = limits;
    }
}

impl AppState {
    pub async fn save_output_styles(
        &self,
        styles: Vec<OutputStyleSelection>,
        expected_revision: i64,
        overridden: bool,
    ) -> Result<Option<OutputStylesSnapshot>, StorageError> {
        SettingsService::from_app_state(self)
            .save_output_styles(styles, expected_revision, overridden)
            .await
    }
    pub(crate) fn apply_output_styles(&self, snapshot: OutputStylesSnapshot) {
        SettingsService::from_app_state(self).apply_output_styles(snapshot)
    }
    pub async fn save_operational_settings(
        &self,
        settings: OperationalSettings,
        expected_revision: i64,
        overridden: bool,
    ) -> Result<Option<OperationalSettingsRecord>, StorageError> {
        SettingsService::from_app_state(self)
            .save_operational_settings(settings, expected_revision, overridden)
            .await
    }
    pub(crate) fn spawn_gateway_resource_limits_update(
        &self,
        limits: GatewayResourceLimits,
        update_guard: tokio::sync::OwnedMutexGuard<()>,
    ) -> tokio::task::JoinHandle<Result<(), StorageError>> {
        SettingsService::from_app_state(self)
            .spawn_gateway_resource_limits_update(limits, update_guard)
    }
    pub(crate) fn apply_operational_settings(&self, record: OperationalSettingsRecord) {
        SettingsService::from_app_state(self).apply_operational_settings(record)
    }
    pub(crate) fn apply_gateway_resource_limits(&self, limits: GatewayResourceLimits) {
        SettingsService::from_app_state(self).apply_gateway_resource_limits(limits)
    }
}

#[derive(Clone)]
pub struct SettingsService {
    pub admin: crate::state::AdminRuntime,
    pub gates: crate::state::GatewayGates,
    pub runtime: crate::state::RuntimeState,
    pub retention_notify: std::sync::Arc<tokio::sync::Notify>,
}

impl SettingsService {
    pub fn from_app_state(state: &AppState) -> Self {
        Self {
            admin: state.admin.clone(),
            gates: state.gates.clone(),
            runtime: state.runtime.clone(),
            retention_notify: state.request_log_retention_notify().clone(),
        }
    }
}
