//! Tools the MCP endpoint offers. Each one reads data about the API key the
//! request authenticated as. No tool takes a key id from the caller, so a
//! client cannot read another key's usage through this endpoint.

use super::protocol::RpcError;
use crate::{
    infra::{
        db::{
            api_key_holder::{
                MAX_RECENT_REQUESTS, active_api_key_record, api_key_holder_json,
                recent_api_key_requests,
            },
            api_keys::api_key_spent_cost,
        },
        telemetry::{api_key_statistics_snapshot, key_statistics_models, key_statistics_summary},
    },
    state::GatewayRuntime,
};
use serde_json::{Map, Value, json};
use std::fmt::Display;

const DEFAULT_WINDOW: &str = "7d";
const DEFAULT_RECENT_LIMIT: usize = 20;
/// Windows `get_usage` accepts, as (argument, telemetry label, minutes).
const WINDOWS: [(&str, &str, i64); 3] = [
    ("24h", "1d", 24 * 60),
    ("7d", "7d", 7 * 24 * 60),
    ("30d", "30d", 30 * 24 * 60),
];
const UNAVAILABLE: &str = "usage data could not be read right now";
const NO_LONGER_ACTIVE: &str = "the API key is no longer active";

enum ToolError {
    /// The caller sent arguments this tool does not accept.
    InvalidArguments(String),
    /// The tool could not answer. The message is safe to show to the client.
    Unavailable(&'static str),
}

pub(crate) fn catalogue() -> Value {
    json!({"tools": [
        {
            "name": "get_usage",
            "description": "Request, token, cost and latency totals for the calling API key over a recent window, with a per-model breakdown and the key's limits and spend.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "range": {
                        "type": "string",
                        "enum": ["24h", "7d", "30d"],
                        "default": DEFAULT_WINDOW,
                        "description": "Window to summarize."
                    }
                },
                "additionalProperties": false
            },
            "annotations": annotations()
        },
        {
            "name": "list_recent_requests",
            "description": "The calling API key's newest requests as metadata: model, provider, status, tokens, latency and cost. Prompt and response content is never included.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "limit": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": MAX_RECENT_REQUESTS,
                        "default": DEFAULT_RECENT_LIMIT,
                        "description": "How many requests to return, newest first."
                    }
                },
                "additionalProperties": false
            },
            "annotations": annotations()
        }
    ]})
}

fn annotations() -> Value {
    json!({
        "readOnlyHint": true,
        "destructiveHint": false,
        "idempotentHint": true,
        "openWorldHint": false
    })
}

/// Runs one `tools/call`. Lookup and argument mistakes are JSON-RPC errors; a
/// tool that cannot answer returns an error result the model can read.
pub(crate) async fn call(
    state: &GatewayRuntime,
    api_key_id: &str,
    params: &Value,
) -> Result<Value, RpcError> {
    let name = params
        .get("name")
        .and_then(Value::as_str)
        .ok_or_else(|| RpcError::invalid_params("tool name is required"))?;
    let empty = Map::new();
    let arguments = match params.get("arguments") {
        None | Some(Value::Null) => &empty,
        Some(Value::Object(arguments)) => arguments,
        Some(_) => return Err(RpcError::invalid_params("arguments must be an object")),
    };
    let outcome = match name {
        "get_usage" => get_usage(state, api_key_id, arguments).await,
        "list_recent_requests" => list_recent_requests(state, api_key_id, arguments).await,
        _ => return Err(RpcError::invalid_params("unknown tool")),
    };
    match outcome {
        Ok(value) => Ok(text_result(value.to_string(), false)),
        Err(ToolError::InvalidArguments(message)) => Err(RpcError::invalid_params(message)),
        Err(ToolError::Unavailable(message)) => Ok(text_result(message.to_owned(), true)),
    }
}

fn text_result(text: String, is_error: bool) -> Value {
    json!({"content": [{"type": "text", "text": text}], "isError": is_error})
}

async fn get_usage(
    state: &GatewayRuntime,
    key_id: &str,
    arguments: &Map<String, Value>,
) -> Result<Value, ToolError> {
    reject_unknown(arguments, &["range"])?;
    let requested = match arguments.get("range") {
        None => DEFAULT_WINDOW,
        Some(Value::String(range)) => range.as_str(),
        Some(_) => "",
    };
    let (range, label, window_minutes) = WINDOWS
        .iter()
        .copied()
        .find(|(argument, _, _)| *argument == requested)
        .ok_or_else(|| {
            ToolError::InvalidArguments("range must be one of 24h, 7d or 30d".to_owned())
        })?;
    let record = active_api_key_record(state.db(), key_id)
        .await
        .map_err(unavailable)?
        .ok_or(ToolError::Unavailable(NO_LONGER_ACTIVE))?;
    let spent = api_key_spent_cost(state.db(), &state.telemetry, key_id).await;
    let key = api_key_holder_json(&record, spent).map_err(unavailable)?;
    let snapshot =
        api_key_statistics_snapshot(state.db(), key_id, label, window_minutes, &state.telemetry)
            .await
            .map_err(unavailable)?;
    Ok(json!({
        "key": key,
        "range": range,
        "summary": key_statistics_summary(&snapshot),
        "models": key_statistics_models(&snapshot),
    }))
}

async fn list_recent_requests(
    state: &GatewayRuntime,
    key_id: &str,
    arguments: &Map<String, Value>,
) -> Result<Value, ToolError> {
    reject_unknown(arguments, &["limit"])?;
    let limit = match arguments.get("limit") {
        None => DEFAULT_RECENT_LIMIT,
        Some(value) => value
            .as_u64()
            .and_then(|limit| usize::try_from(limit).ok())
            .filter(|limit| (1..=MAX_RECENT_REQUESTS).contains(limit))
            .ok_or_else(|| {
                ToolError::InvalidArguments(format!(
                    "limit must be an integer from 1 to {MAX_RECENT_REQUESTS}"
                ))
            })?,
    };
    let mut requests = recent_api_key_requests(state.db(), key_id)
        .await
        .map_err(unavailable)?;
    requests.truncate(limit);
    Ok(json!({"requests": requests}))
}

fn reject_unknown(arguments: &Map<String, Value>, allowed: &[&str]) -> Result<(), ToolError> {
    if arguments.keys().all(|key| allowed.contains(&key.as_str())) {
        Ok(())
    } else {
        Err(ToolError::InvalidArguments(
            "arguments contain a field this tool does not accept".to_owned(),
        ))
    }
}

/// Logs the storage detail for the operator and returns only the fixed message.
fn unavailable(error: impl Display) -> ToolError {
    tracing::warn!(%error, "MCP tool could not read API key data");
    ToolError::Unavailable(UNAVAILABLE)
}
