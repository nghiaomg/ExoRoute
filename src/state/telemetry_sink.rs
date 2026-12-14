//! Telemetry recording seam (D-13): one record method.

use crate::infra::telemetry::Telemetry;
use crate::state::RequestLogRecord;

#[derive(Clone, Debug)]
pub enum TelemetryEvent {
    RequestLog(Box<RequestLogRecord>),
    ApiKeyUsage(String),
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
            TelemetryEvent::RequestLog(record) => self.enqueue_request_log(*record),
            TelemetryEvent::ApiKeyUsage(api_key_id) => self.record_api_key_usage(api_key_id),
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
