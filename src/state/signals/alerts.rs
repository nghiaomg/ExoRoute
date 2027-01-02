//! Typed alert events and the sink seam (D-10).
use std::sync::RwLock;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AlertEvent {
    CircuitBreakerOpen {
        detail: String,
    },
    ProviderAuthError {
        detail: String,
    },
    BudgetThreshold {
        key_id: String,
    },
    /// A provider key's quota is nearly used up. `window` identifies the reset
    /// period so each one alerts once.
    QuotaLow {
        key_id: String,
        quota_id: String,
        window: i64,
        detail: String,
    },
}

impl AlertEvent {
    pub fn kind(&self) -> &'static str {
        match self {
            Self::CircuitBreakerOpen { .. } => "circuit_breaker_open",
            Self::ProviderAuthError { .. } => "provider_auth_error",
            Self::BudgetThreshold { .. } => "budget_threshold",
            Self::QuotaLow { .. } => "quota_low",
        }
    }
    pub fn detail(&self) -> String {
        match self {
            Self::CircuitBreakerOpen { detail } | Self::ProviderAuthError { detail } => {
                detail.clone()
            }
            Self::QuotaLow { detail, .. } => detail.clone(),
            Self::BudgetThreshold { key_id } => format!("gateway key {key_id} budget check"),
        }
    }
}

pub trait AlertSink: Send + Sync {
    fn record(&self, event: AlertEvent);
}

#[derive(Default)]
pub struct NoopAlertSink;

impl AlertSink for NoopAlertSink {
    fn record(&self, _event: AlertEvent) {}
}

pub struct AlertsCell {
    sink: RwLock<std::sync::Arc<dyn AlertSink>>,
}

impl AlertsCell {
    pub fn new() -> Self {
        Self {
            sink: RwLock::new(std::sync::Arc::new(NoopAlertSink)),
        }
    }
    pub fn current(&self) -> std::sync::Arc<dyn AlertSink> {
        self.sink.read().unwrap_or_else(|p| p.into_inner()).clone()
    }
    pub fn set(&self, sink: std::sync::Arc<dyn AlertSink>) {
        *self.sink.write().unwrap_or_else(|p| p.into_inner()) = sink;
    }
    pub fn record(&self, event: AlertEvent) {
        self.current().record(event);
    }
}

impl Default for AlertsCell {
    fn default() -> Self {
        Self::new()
    }
}
