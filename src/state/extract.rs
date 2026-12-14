//! Axum `FromRef` projections of `AppState` slices.
//! Moved out of `state/mod.rs` along the router-assembly boundary: each
//! impl only clones one ownership slice, so handlers keep depending on
//! the narrow runtime types instead of the whole facade.

use super::{AppState, Clock};
use crate::config::Config;
use crate::infra::storage::Database;
use crate::infra::telemetry::Telemetry;
use crate::state::{
    AdminRuntime, AlertsCell, GatewayGates, GatewayRuntime, ProcessStats, ProviderRuntime,
    RequestLiveRegistry, RuntimeState, SettingsService,
};
use std::sync::Arc;
use tokio::sync::watch;
impl axum::extract::FromRef<AppState> for AdminRuntime {
    fn from_ref(s: &AppState) -> Self {
        s.admin.clone()
    }
}
impl axum::extract::FromRef<AppState> for GatewayRuntime {
    fn from_ref(s: &AppState) -> Self {
        Self {
            admin: s.admin.clone(),
            gates: s.gates.clone(),
            runtime: s.runtime.clone(),
            telemetry: s.telemetry.clone(),
            journal: s.continuity_journal.clone(),
            shutdown: s.shutdown.clone(),
            request_live: s.request_live.clone(),
            alerts: s.alerts.clone(),
            clock: s.clock.clone(),
            process: s.process.clone(),
        }
    }
}
impl axum::extract::FromRef<AppState> for GatewayGates {
    fn from_ref(s: &AppState) -> Self {
        s.gates.clone()
    }
}
impl axum::extract::FromRef<AppState> for ProviderRuntime {
    fn from_ref(s: &AppState) -> Self {
        s.providers.clone()
    }
}
impl axum::extract::FromRef<AppState> for RuntimeState {
    fn from_ref(s: &AppState) -> Self {
        s.runtime.clone()
    }
}
impl axum::extract::FromRef<AppState> for Arc<Config> {
    fn from_ref(s: &AppState) -> Self {
        s.admin.config.clone()
    }
}
impl axum::extract::FromRef<AppState> for Database {
    fn from_ref(s: &AppState) -> Self {
        s.admin.db.clone()
    }
}
impl axum::extract::FromRef<AppState> for Telemetry {
    fn from_ref(s: &AppState) -> Self {
        s.telemetry.clone()
    }
}
impl axum::extract::FromRef<AppState> for Arc<dyn Clock> {
    fn from_ref(s: &AppState) -> Self {
        s.clock.clone()
    }
}
impl axum::extract::FromRef<AppState> for ProcessStats {
    fn from_ref(s: &AppState) -> Self {
        s.process.clone()
    }
}
impl axum::extract::FromRef<AppState> for SettingsService {
    fn from_ref(s: &AppState) -> Self {
        SettingsService::from_app_state(s)
    }
}
impl axum::extract::FromRef<AppState> for Arc<RequestLiveRegistry> {
    fn from_ref(s: &AppState) -> Self {
        s.request_live.clone()
    }
}
impl axum::extract::FromRef<AppState> for watch::Sender<bool> {
    fn from_ref(s: &AppState) -> Self {
        s.shutdown.clone()
    }
}
impl axum::extract::FromRef<AppState> for Arc<AlertsCell> {
    fn from_ref(s: &AppState) -> Self {
        s.alerts.clone()
    }
}
