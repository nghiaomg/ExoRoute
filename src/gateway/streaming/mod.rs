use super::{GatewayRequestLog, log_request};
use crate::{
    config::GatewayResourceLimits,
    infra::telemetry::RequestAnalytics,
    protocol::{Protocol, UpstreamProtocol, inclusive_input_tokens, uncached_input_tokens},
    provider_adapters::ResponsesStreamAccumulator,
    state::{DynamicSemaphore, DynamicSemaphorePermit, RequestLiveGuard},
};
use axum::{
    body::Body,
    http::{HeaderValue, StatusCode, header},
    response::Response,
};
use bytes::Bytes;
use futures_util::StreamExt;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    pin::Pin,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU8, Ordering},
    },
    time::{Duration, Instant},
};
use tokio::sync::watch;

mod encode;
mod errors;
mod extract;
mod finalize;
mod gemini_client;
mod google;
mod messages;
mod preflight;
mod reader;
mod tool_calls;
mod translate;
mod translation;

use google::*;

#[cfg(test)]
use errors::sanitize_stream_error_detail;
use errors::{
    ResponsesTerminal, extract_stream_error, is_responses_terminal_event, responses_terminal_state,
};

pub(crate) type UpstreamChunkStream =
    Pin<Box<dyn futures_util::Stream<Item = Result<Bytes, reqwest::Error>> + Send>>;

const STREAM_OUTCOME_COMPLETED: u8 = 1;
const STREAM_OUTCOME_FAILED: u8 = 2;
const MAX_STREAM_ERROR_CHARS: usize = 2 * 1024;
const MAX_MESSAGES_STREAM_BLOCKS: usize = 128;

#[derive(Clone, Default)]
pub(super) struct StreamOutcome(Arc<AtomicU8>);

impl StreamOutcome {
    pub(super) fn complete(&self) {
        self.0.store(STREAM_OUTCOME_COMPLETED, Ordering::Release);
    }

    pub(super) fn fail(&self) {
        self.0.store(STREAM_OUTCOME_FAILED, Ordering::Release);
    }

    pub(super) fn failed(&self) -> bool {
        self.0.load(Ordering::Acquire) == STREAM_OUTCOME_FAILED
    }

    pub(super) fn completed(&self) -> bool {
        self.0.load(Ordering::Acquire) == STREAM_OUTCOME_COMPLETED
    }
}

pub(super) struct StreamLog {
    pub(super) state: crate::state::GatewayRuntime,
    pub(super) request_id: String,
    pub(super) row_id: String,
    pub(super) route_alias: String,
    pub(super) route_id: Option<String>,
    pub(super) provider_id: String,
    pub(super) proxy_id: Option<String>,
    pub(super) proxy_traffic_sample: Option<Arc<crate::state::ProxyTrafficSample>>,
    pub(super) model: String,
    pub(super) api_key_id: Option<String>,
    pub(super) provider_credential_id: Option<String>,
    pub(super) client_protocol: Protocol,
    pub(super) upstream_protocol: UpstreamProtocol,
    pub(super) reasoning_effort: Option<String>,
    pub(super) started: Instant,
    pub(super) run_id: Option<String>,
    pub(super) live: RequestLiveGuard,
    // Keep the provider's bulkhead slot until the downstream consumes or
    // drops the full upstream stream.
    pub(super) _provider_permit: DynamicSemaphorePermit,
    pub(super) circuit_probe: crate::state::CircuitProbePermit,
    pub(super) sse_processing_slots: std::sync::Arc<DynamicSemaphore>,
    /// Per-request usage handle the translation state reports into, so a
    /// stream that is abandoned before finalization can still log the tokens
    /// the upstream already reported.
    pub(super) analytics: Option<RequestAnalytics>,
    /// Set once the normal finalization logged this request. `Drop` then
    /// leaves the record alone instead of logging the stream a second time.
    pub(super) finalized: AtomicBool,
    /// App shutdown signal. An abandoned stream can only be recorded from
    /// `Drop`, where no caller is left to say why the stream ended, so the
    /// record distinguishes a gateway shutdown from a client disconnect by
    /// reading this watch at that point.
    pub(super) shutdown: watch::Receiver<bool>,
}

impl StreamLog {
    /// Marks the request as already recorded by `log_failed_stream` or
    /// `log_completed_stream`.
    pub(super) fn mark_finalized(&self) {
        self.finalized.store(true, Ordering::Release);
    }

    /// Whether the gateway is shutting down, which is why the stream ended
    /// when no client disconnect caused it.
    pub(super) fn interrupted_by_shutdown(&self) -> bool {
        *self.shutdown.borrow()
    }

    pub(super) fn finalized(&self) -> bool {
        self.finalized.load(Ordering::Acquire)
    }
}

pub(super) struct StreamTranslationConfig {
    pub(super) upstream_protocol: UpstreamProtocol,
    pub(super) client_protocol: Protocol,
    pub(super) request_id: String,
    pub(super) model: String,
    pub(super) idle_timeout: Duration,
    pub(super) continuity_enabled: bool,
    pub(super) overall_timeout: Option<Duration>,
    pub(super) outcome: StreamOutcome,
    pub(super) analytics: Option<RequestAnalytics>,
    pub(super) resource_limits: GatewayResourceLimits,
    pub(super) shutdown: watch::Receiver<bool>,
    pub(super) log: Option<StreamLog>,
}
// This tree is one implementation unit: the translation state machine, the
// Messages block encoder, the SSE preflight, the upstream decoders, and the
// client encoders compose directly, so they share a single namespace here.
pub(crate) use encode::*;
pub(crate) use extract::*;
pub(crate) use finalize::*;
pub(crate) use messages::*;
pub(crate) use preflight::*;
pub(crate) use reader::*;
pub(crate) use tool_calls::*;
pub(crate) use translate::*;

#[cfg(test)]
mod tests;
