//! Gemini `generateContent` client requests decoded into the canonical request.
//!
//! The gateway route supplies `model` (from the URL path) and `stream` (from
//! the method) before decoding, so the body only carries GenerateContent
//! fields. Content the canonical model cannot represent is rejected with the
//! offending field named; it is never dropped.

use super::shared::{valid_base64, validate_function_name};
use super::*;
use std::collections::{HashMap, HashSet, VecDeque};

/// Top-level fields this decoder reads. Any other top-level key is kept as
/// metadata, exactly as the other client decoders keep unmodeled fields.
const MODELED_FIELDS: &[&str] = &[
    "model",
    "stream",
    "contents",
    "systemInstruction",
    "tools",
    "toolConfig",
    "generationConfig",
];
const GENERATION_FIELDS: &[&str] = &[
    "temperature",
    "topP",
    "maxOutputTokens",
    "stopSequences",
    "candidateCount",
];
const PART_FIELDS: &[&str] = &[
    "text",
    "thought",
    "thoughtSignature",
    "inlineData",
    "fileData",
    "functionCall",
    "functionResponse",
];
const DECLARATION_FIELDS: &[&str] = &["name", "description", "parameters", "parametersJsonSchema"];

pub(in crate::protocol) fn decode_request(body: &Value) -> Result<CanonicalRequest, String> {
    let model = string_field(body, "model")?;
    let mut calls = PendingCalls::default();
    let mut messages = Vec::new();
    if let Some(system) = body.get("systemInstruction") {
        let parts = system
            .get("parts")
            .and_then(Value::as_array)
            .ok_or("systemInstruction.parts must be an array")?;
        let mut content = Vec::with_capacity(parts.len());
        for part in parts {
            match decode_part(part, &Role::System, &mut calls)? {
                block @ ContentBlock::Text { .. } => content.push(block),
                _ => return Err("systemInstruction supports text parts only".to_owned()),
            }
        }
        messages.push(Message {
            role: Role::System,
            content,
            name: None,
        });
    }
    let turns = body
        .get("contents")
        .and_then(Value::as_array)
        .ok_or("contents must be an array")?;
    if turns.is_empty() {
        return Err("contents must contain at least one turn".to_owned());
    }
    for turn in turns {
        let role = decode_turn_role(turn.get("role"))?;
        let parts = turn
            .get("parts")
            .and_then(Value::as_array)
            .ok_or("content parts must be an array")?;
        let mut content = Vec::with_capacity(parts.len());
        for part in parts {
            content.push(decode_part(part, &role, &mut calls)?);
        }
        messages.push(Message {
            role,
            content,
            name: None,
        });
    }
    let tools = decode_tools(body.get("tools"))?;
    let tool_choice = decode_tool_choice(body.get("toolConfig"))?;
    let generation = match body.get("generationConfig") {
        None => None,
        Some(value) => Some(
            value
                .as_object()
                .ok_or("generationConfig must be an object")?,
        ),
    };
    if let Some(generation) = generation {
        if let Some(field) = generation
            .keys()
            .find(|key| !GENERATION_FIELDS.contains(&key.as_str()))
        {
            return Err(format!("unsupported generationConfig field '{field}'"));
        }
        if let Some(count) = generation.get("candidateCount")
            && count.as_u64() != Some(1)
        {
            return Err("only candidateCount 1 is supported".to_owned());
        }
    }
    let field = |name: &str| generation.and_then(|generation| generation.get(name));
    Ok(CanonicalRequest {
        source_protocol: Protocol::GoogleGenerateContent,
        model,
        messages,
        tools,
        tool_choice,
        temperature: optional_f32(field("temperature"), "temperature", 0.0, 2.0)?,
        top_p: optional_f32(field("topP"), "topP", 0.0, 1.0)?,
        max_tokens: optional_u32(field("maxOutputTokens"), "maxOutputTokens")?,
        stop: parse_string_list(field("stopSequences")),
        stream: optional_bool(body.get("stream"), "stream")?.unwrap_or(false),
        metadata: super::super::request_decoding::unmodeled_metadata(body, MODELED_FIELDS),
        output_styles_applied: false,
    })
}

fn decode_turn_role(value: Option<&Value>) -> Result<Role, String> {
    match value {
        None | Some(Value::Null) => Ok(Role::User),
        Some(Value::String(role)) => match role.as_str() {
            "user" | "function" => Ok(Role::User),
            "model" => Ok(Role::Assistant),
            other => Err(format!("unsupported Gemini content role '{other}'")),
        },
        Some(_) => Err("content role must be a string".to_owned()),
    }
}

/// Gemini references function responses by name when no id is given, so each
/// call records its id in issue order and a response without an id claims the
/// earliest unanswered call with the same name.
#[derive(Default)]
struct PendingCalls {
    issued: usize,
    by_name: HashMap<String, VecDeque<String>>,
    answered: HashSet<String>,
}

impl PendingCalls {
    fn record_call(&mut self, name: &str, id: Option<&str>) -> String {
        let id = match id {
            Some(id) => id.to_owned(),
            None => {
                self.issued = self.issued.saturating_add(1);
                format!("gemini_call_{}", self.issued)
            }
        };
        self.by_name
            .entry(name.to_owned())
            .or_default()
            .push_back(id.clone());
        id
    }

    fn claim_response(&mut self, name: &str, id: Option<&str>) -> Result<String, String> {
        let claimed = match id {
            Some(id) => id.to_owned(),
            None => self
                .by_name
                .get(name)
                .and_then(VecDeque::front)
                .cloned()
                .ok_or_else(|| {
                    format!("functionResponse '{name}' has no preceding functionCall")
                })?,
        };
        if let Some(queue) = self.by_name.get_mut(name)
            && let Some(position) = queue.iter().position(|pending| *pending == claimed)
        {
            queue.remove(position);
        }
        if !self.answered.insert(claimed.clone()) {
            return Err(format!(
                "functionResponse id '{claimed}' was already answered"
            ));
        }
        Ok(claimed)
    }
}

const PAYLOAD_FIELDS: &[&str] = &[
    "text",
    "inlineData",
    "fileData",
    "functionCall",
    "functionResponse",
];

fn decode_part(
    part: &Value,
    role: &Role,
    calls: &mut PendingCalls,
) -> Result<ContentBlock, String> {
    let object = part.as_object().ok_or("content part must be an object")?;
    if let Some(field) = object
        .keys()
        .find(|key| !PART_FIELDS.contains(&key.as_str()))
    {
        return Err(format!("unsupported Gemini content part field '{field}'"));
    }
    let payloads = object
        .keys()
        .filter(|key| PAYLOAD_FIELDS.contains(&key.as_str()))
        .count();
    if payloads != 1 {
        return Err("each Gemini content part must contain exactly one payload".to_owned());
    }
    if let Some(text) = object.get("text") {
        let text = text
            .as_str()
            .ok_or("Gemini text part must be a string")?
            .to_owned();
        let thought = optional_bool(object.get("thought"), "thought")?.unwrap_or(false);
        if !thought {
            return Ok(ContentBlock::Text { text });
        }
        if !matches!(role, Role::Assistant) {
            return Err("thought parts are only valid in model turns".to_owned());
        }
        return Ok(ContentBlock::Reasoning { text });
    }
    if let Some(inline) = object.get("inlineData") {
        let mime_type = inline
            .get("mimeType")
            .and_then(Value::as_str)
            .ok_or("inlineData.mimeType must be a string")?;
        let data = inline
            .get("data")
            .and_then(Value::as_str)
            .ok_or("inlineData.data must be a string")?;
        if !valid_base64(data) {
            return Err("inlineData.data must be base64".to_owned());
        }
        return Ok(if mime_type.starts_with("image/") {
            ContentBlock::Image {
                url: format!("data:{mime_type};base64,{data}"),
                detail: None,
            }
        } else {
            ContentBlock::Document {
                source: DocumentSource::Base64 {
                    media_type: mime_type.to_owned(),
                    data: data.to_owned(),
                },
                filename: None,
            }
        });
    }
    if let Some(file) = object.get("fileData") {
        let uri = file
            .get("fileUri")
            .and_then(Value::as_str)
            .filter(|uri| uri.starts_with("https://") || uri.starts_with("http://"))
            .ok_or("fileData.fileUri must be an http(s) URL")?
            .to_owned();
        let mime_type = file.get("mimeType").and_then(Value::as_str).unwrap_or("");
        return Ok(if mime_type.starts_with("image/") {
            ContentBlock::Image {
                url: uri,
                detail: None,
            }
        } else {
            ContentBlock::Document {
                source: DocumentSource::Url { url: uri },
                filename: None,
            }
        });
    }
    if let Some(call) = object.get("functionCall") {
        if !matches!(role, Role::Assistant) {
            return Err("functionCall parts are only valid in model turns".to_owned());
        }
        let name = call
            .get("name")
            .and_then(Value::as_str)
            .ok_or("functionCall.name must be a string")?;
        validate_function_name(name)?;
        let id = match call.get("id") {
            None | Some(Value::Null) => None,
            Some(Value::String(id)) if !id.trim().is_empty() => Some(id.as_str()),
            Some(_) => return Err("functionCall.id must be a non-empty string".to_owned()),
        };
        let arguments = match call.get("args") {
            None | Some(Value::Null) => json!({}),
            Some(args) if args.is_object() => args.clone(),
            Some(_) => return Err("functionCall.args must be an object".to_owned()),
        };
        let id = calls.record_call(name, id);
        return Ok(ContentBlock::ToolCall {
            id,
            name: name.to_owned(),
            arguments,
        });
    }
    if let Some(response) = object.get("functionResponse") {
        if matches!(role, Role::Assistant) {
            return Err("functionResponse parts are only valid in user turns".to_owned());
        }
        let name = response
            .get("name")
            .and_then(Value::as_str)
            .ok_or("functionResponse.name must be a string")?;
        let id = match response.get("id") {
            None | Some(Value::Null) => None,
            Some(Value::String(id)) if !id.trim().is_empty() => Some(id.as_str()),
            Some(_) => return Err("functionResponse.id must be a non-empty string".to_owned()),
        };
        let payload = match response.get("response") {
            None | Some(Value::Null) => json!({}),
            Some(value) if value.is_object() => value.clone(),
            Some(_) => return Err("functionResponse.response must be an object".to_owned()),
        };
        let tool_call_id = calls.claim_response(name, id)?;
        return Ok(ContentBlock::ToolResult {
            tool_call_id,
            content: vec![ContentBlock::Text {
                text: payload.to_string(),
            }],
        });
    }
    Err("each Gemini content part must contain exactly one payload".to_owned())
}

fn decode_tools(value: Option<&Value>) -> Result<Vec<Tool>, String> {
    let Some(value) = value else {
        return Ok(Vec::new());
    };
    let entries = value.as_array().ok_or("tools must be an array")?;
    let mut tools = Vec::new();
    for entry in entries {
        let object = entry.as_object().ok_or("tool must be an object")?;
        if let Some(field) = object
            .keys()
            .find(|key| key.as_str() != "functionDeclarations")
        {
            return Err(format!("unsupported Gemini tool '{field}'"));
        }
        let declarations = object
            .get("functionDeclarations")
            .and_then(Value::as_array)
            .ok_or("functionDeclarations must be an array")?;
        for declaration in declarations {
            let declaration_object = declaration
                .as_object()
                .ok_or("function declaration must be an object")?;
            if let Some(field) = declaration_object
                .keys()
                .find(|key| !DECLARATION_FIELDS.contains(&key.as_str()))
            {
                return Err(format!("unsupported function declaration field '{field}'"));
            }
            let name = declaration_object
                .get("name")
                .and_then(Value::as_str)
                .ok_or("function declaration name must be a string")?;
            validate_function_name(name)?;
            let description = match declaration_object.get("description") {
                None | Some(Value::Null) => None,
                Some(Value::String(text)) => Some(text.clone()),
                Some(_) => {
                    return Err("function declaration description must be a string".to_owned());
                }
            };
            let parameters = match (
                declaration_object.get("parametersJsonSchema"),
                declaration_object.get("parameters"),
            ) {
                (Some(_), Some(_)) => {
                    return Err(
                        "function declaration cannot set both parameters and parametersJsonSchema"
                            .to_owned(),
                    );
                }
                (Some(schema), None) if schema.is_object() => schema.clone(),
                (Some(_), None) => {
                    return Err("parametersJsonSchema must be an object".to_owned());
                }
                (None, Some(schema)) if schema.is_object() => {
                    lowercase_schema_types(schema.clone())
                }
                (None, Some(_)) => return Err("parameters must be an object".to_owned()),
                (None, None) => json!({"type": "object", "properties": {}}),
            };
            tools.push(Tool {
                name: name.to_owned(),
                description,
                parameters,
            });
        }
    }
    Ok(tools)
}

/// Gemini's schema dialect writes `type` in upper case (`OBJECT`, `STRING`).
/// The canonical tool schema is JSON Schema, so the type names are lowered.
fn lowercase_schema_types(value: Value) -> Value {
    match value {
        Value::Object(map) => Value::Object(
            map.into_iter()
                .map(|(key, value)| {
                    let value = match (key.as_str(), value) {
                        ("type", Value::String(kind)) => Value::String(kind.to_ascii_lowercase()),
                        (_, value) => lowercase_schema_types(value),
                    };
                    (key, value)
                })
                .collect(),
        ),
        Value::Array(items) => {
            Value::Array(items.into_iter().map(lowercase_schema_types).collect())
        }
        other => other,
    }
}

fn decode_tool_choice(value: Option<&Value>) -> Result<Option<Value>, String> {
    let Some(config) = value else {
        return Ok(None);
    };
    let Some(calling) = config.get("functionCallingConfig") else {
        return Ok(None);
    };
    let allowed = match calling.get("allowedFunctionNames") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(names)) => names
            .iter()
            .map(|name| {
                name.as_str()
                    .filter(|name| !name.trim().is_empty())
                    .ok_or("allowedFunctionNames entries must be non-empty strings")
            })
            .collect::<Result<Vec<_>, _>>()?,
        Some(_) => return Err("allowedFunctionNames must be an array".to_owned()),
    };
    let mode = calling
        .get("mode")
        .and_then(Value::as_str)
        .unwrap_or("MODE_UNSPECIFIED");
    match mode {
        "MODE_UNSPECIFIED" => Ok(None),
        "AUTO" => Ok(Some(json!("auto"))),
        "NONE" => Ok(Some(json!("none"))),
        "ANY" => match allowed.as_slice() {
            [] => Ok(Some(json!("required"))),
            [name] => Ok(Some(
                json!({"type": "function", "function": {"name": name}}),
            )),
            _ => Err("ANY with more than one allowedFunctionNames is not supported".to_owned()),
        },
        other => Err(format!("unsupported functionCallingConfig mode '{other}'")),
    }
}
