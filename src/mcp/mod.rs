//! Read-only Model Context Protocol endpoint at `/mcp`, over Streamable HTTP.
//!
//! The endpoint is off unless `EXOROUTE_MCP_ENABLED=true`. Every request must
//! carry a gateway API key through the same middleware as `/v1`, so it shares
//! that key's rate limit and in-flight bound. The tools answer only with that
//! key's own usage. A request that names an `Origin` is refused before
//! authentication, as the specification requires for servers that a browser
//! could reach through DNS rebinding.

mod protocol;
mod tools;

#[cfg(test)]
mod tests;

use crate::{
    gateway::{GatewayRequestContext, require_api_key},
    state::{AppState, GatewayRuntime},
};
use axum::{
    Extension, Json, Router,
    body::Body,
    extract::{Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::post,
};
use protocol::{
    Envelope, INVALID_REQUEST, METHOD_NOT_FOUND, PARSE_ERROR, PROTOCOL_VERSION_HEADER, RpcError,
    envelope, error_response, is_supported_version, negotiate_version, result_response,
};
use serde_json::{Value, json};

const MCP_PATH: &str = "/mcp";
/// Largest request body read. Tool calls are small; the bound applies before parsing.
const MAX_MESSAGE_BYTES: usize = 64 * 1024;

/// The `/mcp` route. Disabled, it adds no routes, so the path answers like any
/// unknown one.
pub(crate) fn router(state: &AppState) -> Router<AppState> {
    if !state.admin.config.mcp_enabled {
        return Router::new();
    }
    Router::new()
        .route(MCP_PATH, post(handle))
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            require_api_key,
        ))
        .route_layer(middleware::from_fn(refuse_origin))
}

/// Refuses any request that carries an `Origin`. The allowlist is empty: native
/// MCP clients send none, and a browser page is never a caller of this endpoint.
async fn refuse_origin(request: Request<Body>, next: Next) -> Response {
    if request.headers().contains_key(header::ORIGIN) {
        return rpc_reply(
            StatusCode::FORBIDDEN,
            error_response(&Value::Null, INVALID_REQUEST, "origin is not allowed"),
        );
    }
    next.run(request).await
}

async fn handle(
    State(state): State<GatewayRuntime>,
    Extension(context): Extension<GatewayRequestContext>,
    request: Request<Body>,
) -> Response {
    let (parts, body) = request.into_parts();
    if !is_json(&parts.headers) {
        return rpc_reply(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            error_response(
                &Value::Null,
                INVALID_REQUEST,
                "content type must be application/json",
            ),
        );
    }
    if let Some(version) = parts.headers.get(PROTOCOL_VERSION_HEADER)
        && !version.to_str().is_ok_and(is_supported_version)
    {
        return rpc_reply(
            StatusCode::BAD_REQUEST,
            error_response(
                &Value::Null,
                INVALID_REQUEST,
                "unsupported MCP-Protocol-Version",
            ),
        );
    }
    let bytes = match axum::body::to_bytes(body, MAX_MESSAGE_BYTES).await {
        Ok(bytes) => bytes,
        Err(_) => {
            return rpc_reply(
                StatusCode::PAYLOAD_TOO_LARGE,
                error_response(
                    &Value::Null,
                    INVALID_REQUEST,
                    "request body is unreadable or larger than 64 KiB",
                ),
            );
        }
    };
    let message: Value = match serde_json::from_slice(&bytes) {
        Ok(message) => message,
        Err(_) => {
            return rpc_reply(
                StatusCode::BAD_REQUEST,
                error_response(&Value::Null, PARSE_ERROR, "request is not valid JSON"),
            );
        }
    };
    if message.is_array() {
        return rpc_reply(
            StatusCode::BAD_REQUEST,
            error_response(
                &Value::Null,
                INVALID_REQUEST,
                "JSON-RPC batches are not supported",
            ),
        );
    }
    match envelope(&message) {
        Err(body) => rpc_reply(StatusCode::BAD_REQUEST, body),
        Ok(Envelope::Accepted) => StatusCode::ACCEPTED.into_response(),
        Ok(Envelope::Request { id, method, params }) => {
            let body = match dispatch(&state, &context.api_key_id, &method, &params).await {
                Ok(result) => result_response(&id, result),
                Err(error) => error_response(&id, error.code, &error.message),
            };
            rpc_reply(StatusCode::OK, body)
        }
    }
}

async fn dispatch(
    state: &GatewayRuntime,
    api_key_id: &str,
    method: &str,
    params: &Value,
) -> Result<Value, RpcError> {
    match method {
        "initialize" => initialize(params),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(tools::catalogue()),
        "tools/call" => tools::call(state, api_key_id, params).await,
        _ => Err(RpcError::new(METHOD_NOT_FOUND, "method not found")),
    }
}

fn initialize(params: &Value) -> Result<Value, RpcError> {
    let requested = params
        .get("protocolVersion")
        .and_then(Value::as_str)
        .ok_or_else(|| RpcError::invalid_params("protocolVersion is required"))?;
    Ok(json!({
        "protocolVersion": negotiate_version(requested),
        "capabilities": {"tools": {"listChanged": false}},
        "serverInfo": {"name": "exoroute", "version": env!("CARGO_PKG_VERSION")},
        "instructions": "Read-only access to the calling API key's own usage, spend and recent requests."
    }))
}

fn is_json(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|media_type| media_type.trim().eq_ignore_ascii_case("application/json"))
}

fn rpc_reply(status: StatusCode, body: Value) -> Response {
    let mut response = (status, Json(body)).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}
