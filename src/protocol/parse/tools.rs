use super::content::string_field;
use crate::protocol::{
    CanonicalRequest, ContentBlock, DocumentSource, Message, Protocol, Role, Tool, Usage,
};
use serde_json::{Value, json};

/// Maximum bytes in a tool/function name accepted by OpenAI-compatible APIs.
pub(crate) const MAX_OPENAI_FUNCTION_NAME_BYTES: usize = 64;

/// Validates a tool/function name against the pattern enforced by
/// OpenAI-compatible providers (`^[a-zA-Z0-9_.-]+$`). Names arrive from client
/// requests and upstream Responses events; without this check an invalid name
/// is replayed into `input[].name` and fails deep in the provider request with
/// an opaque error. Rejecting at the boundary keeps the failure actionable.
pub(crate) fn validate_openai_function_name(name: &str, where_: &str) -> Result<(), String> {
    let valid = !name.is_empty()
        && name.len() <= MAX_OPENAI_FUNCTION_NAME_BYTES
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.'));
    if valid {
        Ok(())
    } else {
        Err(format!(
            "{where_} name must use ASCII letters, digits, underscore, dash, or dot and be at most {MAX_OPENAI_FUNCTION_NAME_BYTES} bytes"
        ))
    }
}

pub(crate) const MAX_TOOLS_PER_REQUEST: usize = 128;

pub(crate) fn tool_list(value: Option<&Value>) -> Result<Vec<&Value>, String> {
    match value {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(tools)) if tools.len() <= MAX_TOOLS_PER_REQUEST => {
            Ok(tools.iter().collect())
        }
        Some(Value::Array(_)) => Err(format!(
            "a request may define at most {MAX_TOOLS_PER_REQUEST} tools"
        )),
        Some(_) => Err("tools must be an array".to_owned()),
    }
}

pub(crate) fn parse_chat_tools(value: Option<&Value>) -> Result<Vec<Tool>, String> {
    tool_list(value)?
        .into_iter()
        .map(|tool| {
            let function = tool.get("function").unwrap_or(tool);
            let name = string_field(function, "name")?;
            validate_openai_function_name(&name, "tool")?;
            let description = function
                .get("description")
                .and_then(Value::as_str)
                .map(str::to_owned);
            let parameters = function
                .get("parameters")
                .cloned()
                .unwrap_or_else(|| json!({"type":"object"}));
            if !parameters.is_object() {
                return Err(format!("tool '{name}' parameters must be a JSON object"));
            }
            Ok(Tool {
                name,
                description,
                parameters,
            })
        })
        .collect()
}

pub(crate) fn parse_response_tools(value: Option<&Value>) -> Result<Vec<Tool>, String> {
    tool_list(value)?
        .into_iter()
        .map(|tool| {
            if tool.get("type").and_then(Value::as_str) != Some("function") {
                return Err("only Responses function tools can be translated".to_owned());
            }
            let name = string_field(tool, "name")?;
            validate_openai_function_name(&name, "tool")?;
            let parameters = tool
                .get("parameters")
                .cloned()
                .unwrap_or_else(|| json!({"type":"object"}));
            if !parameters.is_object() {
                return Err(format!("tool '{name}' parameters must be a JSON object"));
            }
            Ok(Tool {
                name,
                description: tool
                    .get("description")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
                parameters,
            })
        })
        .collect()
}

pub(crate) fn parse_messages_tools(value: Option<&Value>) -> Result<Vec<Tool>, String> {
    tool_list(value)?
        .into_iter()
        .map(|tool| {
            let name = string_field(tool, "name")?;
            let parameters = tool
                .get("input_schema")
                .cloned()
                .unwrap_or_else(|| json!({"type":"object"}));
            if !parameters.is_object() {
                return Err(format!("tool '{name}' input_schema must be a JSON object"));
            }
            Ok(Tool {
                name,
                description: tool
                    .get("description")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
                parameters,
            })
        })
        .collect()
}

pub(crate) enum CanonicalToolChoice {
    Auto,
    None,
    Required,
    Named(String),
}

pub(crate) fn parse_tool_choice(value: &Value) -> Result<CanonicalToolChoice, String> {
    if let Some(value) = value.as_str() {
        return match value {
            "auto" => Ok(CanonicalToolChoice::Auto),
            "none" => Ok(CanonicalToolChoice::None),
            "required" | "any" => Ok(CanonicalToolChoice::Required),
            _ => Err("unsupported tool_choice value".to_owned()),
        };
    }
    let kind = value
        .get("type")
        .and_then(Value::as_str)
        .ok_or("tool_choice must be a supported string or object")?;
    match kind {
        "auto" => Ok(CanonicalToolChoice::Auto),
        "none" => Ok(CanonicalToolChoice::None),
        "required" | "any" => Ok(CanonicalToolChoice::Required),
        "function" => {
            let name = value
                .get("function")
                .and_then(|function| function.get("name"))
                .or_else(|| value.get("name"))
                .and_then(Value::as_str)
                .filter(|name| !name.trim().is_empty() && name.len() <= 256)
                .ok_or("function tool_choice requires a name of at most 256 bytes")?;
            Ok(CanonicalToolChoice::Named(name.to_owned()))
        }
        "tool" => {
            let name = value
                .get("name")
                .and_then(Value::as_str)
                .filter(|name| !name.trim().is_empty() && name.len() <= 256)
                .ok_or("tool tool_choice requires a name of at most 256 bytes")?;
            Ok(CanonicalToolChoice::Named(name.to_owned()))
        }
        _ => Err("unsupported tool_choice object".to_owned()),
    }
}
