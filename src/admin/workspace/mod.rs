//! Dashboard workspace chat relay: one-off model conversations for the admin.
//!
//! The workspace chat is an interactive scratchpad: the dashboard sends a
//! system prompt, message text, optional inline images and documents, and
//! per-request thinking preferences to one saved provider model. Unlike the
//! gateway pipeline this endpoint writes nothing to storage: no request log,
//! no telemetry event, no usage meter, and no credential state change. The
//! only side effect is the upstream inference call itself, so a conversation
//! never reaches the LMDB environment.
//!
//! Handlers live here; target preparation, credential resolution, and the
//! model picker listing live in `target.rs`.
//!
//! Admission control: both relay handlers acquire one permit from the
//! bounded `admin_workspace_chat_in_flight` semaphore before any provider
//! work and hold it until the turn finishes (streaming: until the SSE
//! bridge ends). A full semaphore fails fast with 429 instead of queueing
//! unbounded inference work; the dashboard parses that as a normal chat
//! error. Every admitted turn also leaves one structured audit line through
//! `tracing` (provider, model, duration, token usage, session family) —
//! metadata only, never message content or credentials — so a chat turn is
//! always attributable even though it writes nothing to LMDB.

use super::*;
use crate::protocol::ContentBlock;
use crate::state::clock::shared_now_instant;
use serde_json::{Value, json};

mod input;
mod proxy_selection;
mod stream;
mod target;

use input::{parse_chat_attachments, parse_chat_target_ids, parse_chat_text_input};
pub(crate) use proxy_selection::{ProxyEgressError, resolve_provider_proxy_egress};
pub(crate) use stream::stream_workspace_chat;
use target::{prepare_chat_turn, resolve_turn_credential, workspace_model_options};

/// Router body limit for the chat POSTs only: attachments are inlined as
/// base64, so these routes need more headroom than the default 2 MiB admin
/// body limit. Applied per-route in `router.rs`; every other admin route
/// keeps the axum default.
pub(crate) const MAX_WORKSPACE_CHAT_BODY_BYTES: usize = 16 * 1024 * 1024;

/// Fail-fast admission permit for one chat turn. Returns 429 with a
/// `Retry-After` hint when the configured concurrency is exhausted instead
/// of queueing inference work behind a saturated upstream.
pub(super) fn acquire_chat_permit(
    state: &crate::state::AdminRuntime,
) -> Result<tokio::sync::OwnedSemaphorePermit, (StatusCode, Json<Value>)> {
    state
        .admin_workspace_chat_in_flight
        .clone()
        .try_acquire_owned()
        .map_err(|_| {
            fail(
                StatusCode::TOO_MANY_REQUESTS,
                "workspace chat is busy; wait for the current replies to finish",
            )
        })
}

/// One structured audit line per admitted chat turn: metadata only (no
/// message text, no reasoning, no credentials), so provider spend through
/// the dashboard remains attributable to a session family.
pub(super) fn audit_chat_turn(
    family_id: &str,
    provider_id: &str,
    model: &str,
    streaming: bool,
    duration_ms: i64,
    input_tokens: Option<u64>,
    output_tokens: Option<u64>,
) {
    tracing::info!(
        family_id,
        provider_id,
        model,
        streaming,
        duration_ms,
        input_tokens,
        output_tokens,
        "workspace chat turn"
    );
}

/// Fail-safe audit sink for a turn that may exit through error paths,
/// decode failures, client cancellation, or task abort.
///
/// The guard is created only after target preparation succeeds and before
/// the upstream relay is called. Dropping it — on every normal or early
/// return — emits exactly one metadata-only line. Callers update the usage
/// cells as soon as the provider reports them; an aborted stream therefore
/// retains the last usage actually observed instead of silently discarding
/// the whole turn.
pub(super) struct ChatTurnAudit {
    family_id: String,
    provider_id: String,
    model: String,
    streaming: bool,
    started: std::time::Instant,
    input_tokens: std::sync::Arc<std::sync::Mutex<Option<u64>>>,
    output_tokens: std::sync::Arc<std::sync::Mutex<Option<u64>>>,
}

impl ChatTurnAudit {
    pub(super) fn new(
        family_id: impl Into<String>,
        provider_id: impl Into<String>,
        model: impl Into<String>,
        streaming: bool,
    ) -> Self {
        Self {
            family_id: family_id.into(),
            provider_id: provider_id.into(),
            model: model.into(),
            streaming,
            started: std::time::Instant::now(),
            input_tokens: std::sync::Arc::new(std::sync::Mutex::new(None)),
            output_tokens: std::sync::Arc::new(std::sync::Mutex::new(None)),
        }
    }

    pub(super) fn record_usage(&self, input_tokens: Option<u64>, output_tokens: Option<u64>) {
        if let Some(tokens) = input_tokens {
            *self
                .input_tokens
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(tokens);
        }
        if let Some(tokens) = output_tokens {
            *self
                .output_tokens
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(tokens);
        }
    }

    pub(super) fn usage_handle(
        &self,
    ) -> (
        std::sync::Arc<std::sync::Mutex<Option<u64>>>,
        std::sync::Arc<std::sync::Mutex<Option<u64>>>,
    ) {
        (self.input_tokens.clone(), self.output_tokens.clone())
    }
}

impl Drop for ChatTurnAudit {
    fn drop(&mut self) {
        let input_tokens = self
            .input_tokens
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .to_owned();
        let output_tokens = self
            .output_tokens
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .to_owned();
        let duration_ms = self.started.elapsed().as_millis() as i64;
        audit_chat_turn(
            &self.family_id,
            &self.provider_id,
            &self.model,
            self.streaming,
            duration_ms,
            input_tokens,
            output_tokens,
        );
    }
}

/// Relays one dashboard chat message to the selected provider model and
/// returns the decoded assistant reply. This handler persists nothing: no
/// request log, no telemetry, no usage meter, and no credential state change,
/// which is the contract the workspace chat promises the admin.
pub(crate) async fn send_workspace_chat(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    context: Option<axum::Extension<crate::state::AdminRequestContext>>,
    Json(input): Json<Value>,
) -> ApiResult {
    // Held for the whole turn; dropped when this future completes.
    let _permit = acquire_chat_permit(&state)?;
    let (provider_id, model) = parse_chat_target_ids(&input)?;
    let text = parse_chat_text_input(&input)?;
    let attachments = parse_chat_attachments(&input)?;
    let turn = prepare_chat_turn(
        &state,
        &gates,
        &provider_id,
        &model,
        &text,
        &attachments,
        false,
    )
    .await?;
    let credential = resolve_turn_credential(&state, &gates, &turn).await?;
    let auth = credential.as_turn_auth();
    let audit = ChatTurnAudit::new(
        context
            .as_ref()
            .map(|c| c.0.family_id.clone())
            .unwrap_or_else(|| "unknown".to_owned()),
        turn.provider_id.clone(),
        model.clone(),
        false,
    );
    let started = shared_now_instant();
    let outcome = provider_adapters::relay_workspace_inference(
        &turn.adapter_id,
        provider_adapters::AdapterWorkspaceChatRequest {
            services: &crate::provider_adapters::AdapterServices {
                db: state.db.clone(),
                config: state.config.clone(),
                runtime: gates.runtime.clone(),
                providers: gates.providers.clone(),
                clock: std::sync::Arc::new(crate::state::SystemClock),
                alerts: std::sync::Arc::new(crate::state::AlertsCell::new()),
                probe_permit: state.admin_provider_probe_in_flight.clone(),
            },
            base_url: &turn.base_url,
            provider_id: &turn.provider_id,
            model: &turn.model,
            auth_type: &turn.auth_type,
            auth_header: turn.auth_header.as_deref(),
            custom_headers: &turn.custom_headers,
            upstream_protocol: turn.upstream_protocol,
            secret: auth.secret,
            oauth_auth: auth.oauth_auth,
            body: turn.upstream_body,
            proxy_endpoints: &turn.proxy_endpoints,
        },
    )
    .await;
    let outcome = match outcome {
        Ok(outcome) => outcome,
        Err(error) => {
            return Err(fail(
                error.status.unwrap_or(StatusCode::BAD_GATEWAY),
                error.message,
            ));
        }
    };
    let duration_ms = started.elapsed().as_millis() as i64;
    let decoded =
        crate::protocol::decode_upstream_response(turn.upstream_protocol, outcome.body(), &model)
            .map_err(|error| {
            fail(
                StatusCode::BAD_GATEWAY,
                crate::security::provider_errors::provider_decode_failure_message(
                    &error,
                    outcome.body(),
                ),
            )
        })?;
    let reply = decoded
        .message
        .content
        .iter()
        .filter_map(|block| {
            if let ContentBlock::Text { text } = block {
                Some(text.as_str())
            } else {
                None
            }
        })
        .collect::<Vec<_>>()
        .join("");
    let reasoning = decoded
        .message
        .content
        .iter()
        .filter_map(|block| {
            if let ContentBlock::Reasoning { text } = block {
                Some(text.as_str())
            } else {
                None
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    audit.record_usage(
        decoded.usage.as_ref().map(|usage| usage.input_tokens),
        decoded.usage.as_ref().map(|usage| usage.output_tokens),
    );
    Ok(Json(json!({
        "reply": reply,
        "reasoning": if reasoning.is_empty() { None } else { Some(reasoning) },
        "model": decoded.model,
        "finish_reason": decoded.finish_reason,
        "usage": decoded.usage.as_ref().map(|usage| json!({
            "input_tokens": usage.input_tokens,
            "output_tokens": usage.output_tokens,
        })),
        "duration_ms": duration_ms,
    })))
}

/// Lists the workspace model picker options in `{prefix}/{model}` form,
/// mirroring the gateway's public alias resolution. Read-only and bounded.
pub(crate) async fn workspace_chat_models(
    State(state): State<crate::state::AdminRuntime>,
) -> ApiResult {
    let (models, truncated) = workspace_model_options(&state).await?;
    let models = models
        .into_iter()
        .map(|option| {
            json!({
                "provider_id": option.provider_id,
                "model": option.model,
                "id": option.id,
            })
        })
        .collect::<Vec<_>>();
    Ok(Json(json!({"models": models, "truncated": truncated})))
}

#[cfg(test)]
mod tests;
