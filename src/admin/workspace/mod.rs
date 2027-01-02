//! Dashboard workspace chat relay: one-off model conversations for the admin.
//!
//! The workspace chat is an interactive scratchpad: the dashboard sends a
//! system prompt, message text, optional inline images and documents, and
//! per-request thinking preferences to one saved provider model. Unlike the
//! gateway pipeline this endpoint writes nothing to storage: no request log,
//! no telemetry event, no usage meter, and no credential state change. The
//! only side effect is the upstream inference call itself. Keeping a
//! conversation is a separate, opt-in request handled by `admin::conversations`.
//!
//! Handlers live here; target preparation, credential resolution, and the
//! model picker listing live in `target.rs`.

use super::*;
use crate::config::provider_catalog::{ModelPricingConfig, estimate_cost_micro_usd};
use crate::protocol::ContentBlock;
use crate::support::clock::now_instant;
use serde_json::{Value, json};

mod input;
mod proxy_selection;
mod stream;
mod target;

use input::{parse_chat_attachments, parse_chat_target_ids, parse_chat_text_input};
pub(crate) use proxy_selection::{ProxyEgressError, resolve_provider_proxy_egress};
pub(crate) use stream::stream_workspace_chat;
use target::{prepare_chat_turn, resolve_turn_credential, workspace_model_options};

/// Router body limit for the chat POST: attachments are inlined as base64, so
/// the route needs more headroom than the default 2 MiB admin body limit while
/// staying an order of magnitude below the gateway's 16 MiB request ceiling.
pub(crate) const MAX_WORKSPACE_CHAT_BODY_BYTES: usize = 16 * 1024 * 1024;

/// Relays one dashboard chat message to the selected provider model and
/// returns the decoded assistant reply. This handler persists nothing: no
/// request log, no telemetry, no usage meter, and no credential state change,
/// which is the contract the workspace chat promises the admin.
pub(crate) async fn send_workspace_chat(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Json(input): Json<Value>,
) -> ApiResult {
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
    let started = now_instant();
    let outcome = provider_adapters::relay_workspace_inference(
        &turn.adapter_id,
        provider_adapters::AdapterWorkspaceChatRequest {
            services: &crate::provider_adapters::AdapterServices {
                db: state.db.clone(),
                config: state.config.clone(),
                runtime: gates.runtime.clone(),
                providers: gates.providers.clone(),
                clock: std::sync::Arc::new(crate::support::clock::SystemClock),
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
    let pricing = state.resolve_model_pricing(&turn.provider_id, &turn.adapter_id, &turn.model);
    let cost_micro_usd = decoded.usage.as_ref().and_then(|usage| {
        usage.cost_micro_usd.or_else(|| {
            estimated_cost_micro_usd(pricing.as_ref(), usage.input_tokens, usage.output_tokens)
        })
    });
    Ok(Json(json!({
        "reply": reply,
        "reasoning": if reasoning.is_empty() { None } else { Some(reasoning) },
        "model": decoded.model,
        "finish_reason": decoded.finish_reason,
        "usage": decoded.usage.as_ref().map(|usage| json!({
            "input_tokens": usage.input_tokens,
            "output_tokens": usage.output_tokens,
        })),
        "cost_micro_usd": cost_micro_usd,
        "duration_ms": duration_ms,
    })))
}

/// Cost from the model's configured prices; `None` when it has none.
fn estimated_cost_micro_usd(
    pricing: Option<&ModelPricingConfig>,
    input_tokens: u64,
    output_tokens: u64,
) -> Option<i64> {
    estimate_cost_micro_usd(pricing?, input_tokens, output_tokens, 0, 0, 0)
        .and_then(|value| i64::try_from(value).ok())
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
