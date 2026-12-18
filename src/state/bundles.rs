//! Composition bundles (S-08): small owned views over the slices for
//! background tasks and narrow handler groups. Each bundle is constructed
//! only by the composition root (`AppState::build_with` via `FromRef`).
use super::{AdminRuntime, AppState, GatewayGates, RuntimeState, SettingsService};
use crate::config::Config;
use crate::infra::storage::Database;
use std::{sync::Arc, time::Duration};
use tokio::sync::{RwLock, watch};

/// Static limiter specs (S-08): one table-driven construction path for every
/// fixed-window/token-bucket limiter owned by the slices. Values are the
/// pre-refactor policies, moved verbatim; `what` documents the invariant
/// that validated/static settings cannot fail construction.
pub(crate) enum LimiterSpec {
    FixedWindow {
        max_requests: u32,
        window: Duration,
        what: &'static str,
    },
    TokenBucket {
        capacity: u32,
        refill_tokens: u32,
        refill_interval: Duration,
        what: &'static str,
    },
}
impl LimiterSpec {
    pub(crate) fn build(&self) -> Arc<crate::security::rate_limit::RateLimiter> {
        let (policy, what) = match self {
            Self::FixedWindow {
                max_requests,
                window,
                what,
            } => (
                crate::security::rate_limit::RateLimitPolicy::FixedWindow {
                    max_requests: *max_requests,
                    window: *window,
                },
                what,
            ),
            Self::TokenBucket {
                capacity,
                refill_tokens,
                refill_interval,
                what,
            } => (
                crate::security::rate_limit::RateLimitPolicy::TokenBucket {
                    capacity: *capacity,
                    refill_tokens: *refill_tokens,
                    refill_interval: *refill_interval,
                },
                what,
            ),
        };
        // Invariant: policies here are compile-time/static configurations
        // (`what` labels the limiter); validation cannot fail at runtime.
        Arc::new(
            crate::security::rate_limit::RateLimiter::new(
                crate::security::rate_limit::RateLimiterConfig::new(policy, 100_000),
            )
            .expect(what),
        )
    }
    pub(crate) const fn fixed(max_requests: u32, window_secs: u64, what: &'static str) -> Self {
        Self::FixedWindow {
            max_requests,
            window: Duration::from_secs(window_secs),
            what,
        }
    }
    pub(crate) const fn bucket(
        capacity: u32,
        refill_tokens: u32,
        refill_secs: u64,
        what: &'static str,
    ) -> Self {
        Self::TokenBucket {
            capacity,
            refill_tokens,
            refill_interval: Duration::from_secs(refill_secs),
            what,
        }
    }
}

#[derive(Clone)]
pub(crate) struct RestoreRuntime {
    pub admin: AdminRuntime,
    pub gates: GatewayGates,
    pub runtime: RuntimeState,
}
impl RestoreRuntime {
    pub fn db(&self) -> &Database {
        &self.admin.db
    }
    pub fn config(&self) -> &Arc<Config> {
        &self.admin.config
    }
    pub fn settings(&self) -> SettingsService {
        SettingsService {
            admin: self.admin.clone(),
            gates: self.gates.clone(),
            runtime: self.runtime.clone(),
            retention_notify: self.runtime.request_log_retention_notify.clone(),
        }
    }
    pub async fn clear_admin_sessions(&self) {
        self.admin.clear_admin_sessions().await
    }
    pub fn admin_key(&self) -> &Arc<RwLock<Option<String>>> {
        &self.admin.admin_key_handle
    }
}
impl axum::extract::FromRef<AppState> for RestoreRuntime {
    fn from_ref(s: &AppState) -> Self {
        Self {
            admin: s.admin.clone(),
            gates: s.gates.clone(),
            runtime: s.runtime.clone(),
        }
    }
}
#[derive(Clone)]
pub(crate) struct CallbackRuntime {
    pub admin: AdminRuntime,
    pub gates: GatewayGates,
    pub runtime: RuntimeState,
    pub shutdown: watch::Sender<bool>,
}
impl CallbackRuntime {
    pub fn shutdown_receiver(&self) -> watch::Receiver<bool> {
        self.shutdown.subscribe()
    }
    pub fn operational_settings(&self) -> crate::infra::db::OperationalSettingsRecord {
        self.runtime.operational_settings()
    }
}
impl axum::extract::FromRef<AppState> for CallbackRuntime {
    fn from_ref(s: &AppState) -> Self {
        Self {
            admin: s.admin.clone(),
            gates: s.gates.clone(),
            runtime: s.runtime.clone(),
            shutdown: s.shutdown.clone(),
        }
    }
}
impl axum::extract::FromRef<CallbackRuntime> for AdminRuntime {
    fn from_ref(s: &CallbackRuntime) -> Self {
        s.admin.clone()
    }
}
impl axum::extract::FromRef<CallbackRuntime> for GatewayGates {
    fn from_ref(s: &CallbackRuntime) -> Self {
        s.gates.clone()
    }
}
