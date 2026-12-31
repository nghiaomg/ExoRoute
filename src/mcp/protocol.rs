//! JSON-RPC 2.0 framing and the protocol constants of the MCP Streamable HTTP
//! transport. The server is stateless: it issues no session id, and every
//! request authenticates on its own. Batches are refused, because the revisions
//! offered here removed JSON-RPC batching.

use serde_json::{Value, json};

/// Revision answered when a client asks for one this server does not speak.
pub(crate) const LATEST_PROTOCOL_VERSION: &str = "2025-11-25";
const SUPPORTED_PROTOCOL_VERSIONS: [&str; 2] = ["2025-11-25", "2025-06-18"];
/// Header every client sends after initialization, naming the negotiated revision.
pub(crate) const PROTOCOL_VERSION_HEADER: &str = "mcp-protocol-version";

pub(crate) const PARSE_ERROR: i64 = -32700;
pub(crate) const INVALID_REQUEST: i64 = -32600;
pub(crate) const METHOD_NOT_FOUND: i64 = -32601;
pub(crate) const INVALID_PARAMS: i64 = -32602;

pub(crate) fn is_supported_version(version: &str) -> bool {
    SUPPORTED_PROTOCOL_VERSIONS.contains(&version)
}

/// The revision an `initialize` answer names: the requested one when it is
/// supported, otherwise the latest, which the client may then refuse.
pub(crate) fn negotiate_version(requested: &str) -> &'static str {
    SUPPORTED_PROTOCOL_VERSIONS
        .into_iter()
        .find(|version| *version == requested)
        .unwrap_or(LATEST_PROTOCOL_VERSION)
}

/// What one inbound message asks the transport to do.
pub(crate) enum Envelope {
    /// A request that needs a JSON-RPC response carrying this id.
    Request {
        id: Value,
        method: String,
        params: Value,
    },
    /// A notification or a client response. Neither gets a body; the transport
    /// answers `202 Accepted`.
    Accepted,
}

/// Classifies one parsed message. A message that is not JSON-RPC 2.0 yields the
/// complete error response to send back.
pub(crate) fn envelope(message: &Value) -> Result<Envelope, Value> {
    let Some(object) = message.as_object() else {
        return Err(error_response(
            &Value::Null,
            INVALID_REQUEST,
            "message must be a JSON object",
        ));
    };
    let Some(method) = object.get("method") else {
        if object.contains_key("result") || object.contains_key("error") {
            return Ok(Envelope::Accepted);
        }
        return Err(error_response(
            &Value::Null,
            INVALID_REQUEST,
            "message has no method",
        ));
    };
    let Some(method) = method.as_str() else {
        return Err(error_response(
            &Value::Null,
            INVALID_REQUEST,
            "method must be a string",
        ));
    };
    let Some(id) = object.get("id") else {
        return Ok(Envelope::Accepted);
    };
    if !(id.is_string() || id.is_number()) {
        return Err(error_response(
            &Value::Null,
            INVALID_REQUEST,
            "id must be a string or a number",
        ));
    }
    Ok(Envelope::Request {
        id: id.clone(),
        method: method.to_owned(),
        params: object.get("params").cloned().unwrap_or_else(|| json!({})),
    })
}

/// A JSON-RPC error raised while handling one request.
#[derive(Debug)]
pub(crate) struct RpcError {
    pub(crate) code: i64,
    pub(crate) message: String,
}

impl RpcError {
    pub(crate) fn new(code: i64, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub(crate) fn invalid_params(message: impl Into<String>) -> Self {
        Self::new(INVALID_PARAMS, message)
    }
}

pub(crate) fn result_response(id: &Value, result: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "result": result})
}

pub(crate) fn error_response(id: &Value, code: i64, message: &str) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message}})
}
