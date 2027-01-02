//! Telemetry recording seam (D-13): one record method.

use crate::infra::telemetry::Telemetry;

#[derive(Clone, Debug)]
pub enum TelemetryEvent {
    ProviderUsage {
        credential_id: String,
        cost_micro_usd: Option<i64>,
        input_tokens: Option<i64>,
        output_tokens: Option<i64>,
    },
}

pub trait TelemetrySink: Send + Sync {
    fn record(&self, event: TelemetryEvent);
}

impl TelemetrySink for Telemetry {
    fn record(&self, event: TelemetryEvent) {
        match event {
            TelemetryEvent::ProviderUsage {
                credential_id,
                cost_micro_usd,
                input_tokens,
                output_tokens,
            } => self.record_provider_usage(
                credential_id,
                cost_micro_usd,
                input_tokens,
                output_tokens,
            ),
        }
    }
}
