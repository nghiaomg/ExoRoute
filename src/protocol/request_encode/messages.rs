//! Messages (Anthropic) request encoder.

use super::*;

pub(super) fn encode(request: &CanonicalRequest, model: &str) -> Result<Value, String> {
    if request.messages.iter().any(|m| {
        matches!(m.role, Role::System | Role::Developer) && m.content.iter().any(is_non_text_media)
    }) {
        return Err("Anthropic system prompts cannot contain image or document blocks; place them in a user message".to_owned());
    }
    let system = request
        .messages
        .iter()
        .filter(|m| matches!(m.role, Role::System | Role::Developer))
        .flat_map(|m| m.content.iter())
        .filter_map(|b| {
            if let ContentBlock::Text { text } = b {
                Some(text.as_str())
            } else {
                None
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let messages: Vec<Value> = request.messages.iter().filter(|m| matches!(m.role, Role::User | Role::Assistant | Role::Tool)).map(|m| {
            let blocks: Vec<Value> = m.content.iter().filter_map(content_to_anthropic_request).filter(|block| !anthropic_content_block_is_empty(block)).collect();
            json!({"role":if matches!(m.role, Role::Tool) {"user"} else {m.role.as_str()},"content":if blocks.is_empty() {json!("")} else {json!(blocks)}})
        }).collect();
    let mut result = json!({"model":model,"messages":messages,"max_tokens":request.max_tokens.unwrap_or(1024),"stream":request.stream});
    if !system.is_empty() {
        result["system"] = json!(system);
    }
    if !request.tools.is_empty() {
        result["tools"] = json!(request.tools.iter().map(|t| json!({"name":t.name,"description":t.description,"input_schema":t.parameters})).collect::<Vec<_>>());
    }
    if !request.stop.is_empty() {
        result["stop_sequences"] = json!(request.stop);
    }
    if let Some(choice) = &request.tool_choice {
        result["tool_choice"] = super::request_encoder(Protocol::Messages)
            .expect("registered in ENCODERS")
            .encode_tool_choice(choice)?;
    }
    if let Some(v) = request.temperature {
        result["temperature"] = json!(v);
    }
    if let Some(v) = request.top_p {
        result["top_p"] = json!(v);
    }
    if request.source_protocol == Protocol::Messages {
        for (key, value) in &request.metadata {
            if result.get(key).is_some() {
                continue;
            }
            if unsafe_forwarding_option(key) {
                return Err(format!("request option '{key}' cannot be forwarded safely"));
            }
            result[key] = value.clone();
        }
    }
    Ok(result)
}

pub(crate) fn content_to_anthropic_request(block: &ContentBlock) -> Option<Value> {
    match block {
        ContentBlock::Thinking { .. } | ContentBlock::RedactedThinking { .. } => {
            Some(internal_thinking_block(block))
        }
        _ => content_to_anthropic(block),
    }
}

pub(crate) fn content_to_anthropic(block: &ContentBlock) -> Option<Value> {
    match block {
        ContentBlock::Text { text } => Some(json!({"type":"text","text":text})),
        ContentBlock::Image { url, .. } if url.starts_with("data:") => {
            let (kind, data) = url.split_once(',')?;
            Some(
                json!({"type":"image","source":{"type":"base64","media_type":kind.strip_prefix("data:")?.strip_suffix(";base64")?,"data":data}}),
            )
        }
        ContentBlock::Image { url, .. } => {
            Some(json!({"type":"image","source":{"type":"url","url":url}}))
        }
        ContentBlock::GeneratedImage { data, media_type } => Some(
            json!({"type":"image","source":{"type":"base64","media_type":media_type,"data":data}}),
        ),
        ContentBlock::Document { source, filename } => {
            let mut value = match source {
                DocumentSource::Url { url } => {
                    json!({"type":"document","source":{"type":"url","url":url}})
                }
                DocumentSource::Base64 { media_type, data } => {
                    json!({"type":"document","source":{"type":"base64","media_type":media_type,"data":data}})
                }
                DocumentSource::Text { text } => {
                    json!({"type":"document","source":{"type":"text","media_type":"text/plain","data":text}})
                }
            };
            if let Some(filename) = filename {
                value["title"] = json!(filename);
            }
            Some(value)
        }
        ContentBlock::ToolResult {
            tool_call_id,
            content,
        } => {
            // A tool that produced no output still needs its tool_use pairing:
            // an empty content array is rejected as `messages.N.content`. Keep
            // the block list whenever any text survived, otherwise fall back to
            // the empty string an Anthropic client sends for an empty result.
            let blocks: Vec<Value> = content
                .iter()
                .filter_map(|block| {
                    if let ContentBlock::Text { text } = block {
                        Some(json!({"type":"text","text":text}))
                    } else {
                        None
                    }
                })
                .collect();
            let has_text = blocks
                .iter()
                .any(|block| !anthropic_content_block_is_empty(block));
            Some(json!({
                "type":"tool_result",
                "tool_use_id":tool_call_id,
                "content":if has_text {json!(blocks)} else {json!("")}
            }))
        }
        ContentBlock::ToolCall {
            id,
            name,
            arguments,
        } => Some(json!({"type":"tool_use","id":id,"name":name,"input":arguments})),
        ContentBlock::Reasoning { text } => Some(json!({"type":"text","text":text})),
        ContentBlock::Thinking {
            thinking,
            signature,
            extra,
        } => {
            let mut value = json!({"type":"thinking","thinking":thinking});
            if let Some(signature) = signature {
                value["signature"] = json!(signature);
            }
            extend_object_fields(&mut value, extra);
            Some(value)
        }
        ContentBlock::RedactedThinking { data, extra } => {
            let mut value = json!({"type":"redacted_thinking","data":data});
            extend_object_fields(&mut value, extra);
            Some(value)
        }
        ContentBlock::ReasoningDetails { .. } => None,
    }
}

/// True when an encoded Anthropic content block encodes no text at all.
///
/// Anthropic rejects an empty text block, and an empty block list is rejected
/// at the message level, so neither may be emitted. Only an exactly empty text
/// block counts: whitespace is a deliberate payload the caller chose to send.
pub(crate) fn anthropic_content_block_is_empty(block: &Value) -> bool {
    block.get("type").and_then(Value::as_str) == Some("text")
        && block.get("text").and_then(Value::as_str) == Some("")
}

pub(crate) fn extend_object_fields(target: &mut Value, extra: &BTreeMap<String, Value>) {
    if let Some(target) = target.as_object_mut() {
        target.extend(
            extra
                .iter()
                .map(|(key, value)| (key.clone(), value.clone())),
        );
    }
}
