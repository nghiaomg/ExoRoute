//! Chat Completions request encoder.

use super::super::request_metadata::{SAFE_PASSTHROUGH_OPTIONS, normalize_reasoning_option};
use super::*;

pub(super) fn encode(request: &CanonicalRequest, model: &str) -> Result<Value, String> {
    if request.messages.iter().any(|m| {
        m.content.iter().any(contains_document)
            || matches!(m.role, Role::System | Role::Developer)
                && m.content.iter().any(is_non_text_media)
    }) {
        return Err("Chat Completions cannot represent document inputs or media in system/developer messages".to_owned());
    }
    let messages: Vec<Value> = request
        .messages
        .iter()
        .flat_map(encode_chat_messages)
        .collect();
    let tools: Vec<Value> = request.tools.iter().map(|tool| json!({"type":"function","function":{"name":tool.name,"description":tool.description,"parameters":tool.parameters}})).collect();
    let mut result = json!({"model":model,"messages":messages,"stream":request.stream});
    // Only Chat-sourced requests carry Chat-shaped options. Other
    // sources reach this branch through the cross-protocol allowance
    // for native options that cannot be represented in Chat; those
    // were dropped before metadata capture and stay dropped here.
    if request.source_protocol == Protocol::ChatCompletions {
        for (key, value) in &request.metadata {
            let lower = key.to_ascii_lowercase();
            if lower == "reasoning" {
                if let Some(normalized) = normalize_reasoning_option(value, model)? {
                    result["reasoning"] = normalized;
                }
                continue;
            }
            if !SAFE_PASSTHROUGH_OPTIONS
                .iter()
                .any(|name| name.eq_ignore_ascii_case(&lower))
                && (lower.contains("key")
                    || lower.contains("token")
                    || lower.contains("authorization")
                    || lower.contains("secret"))
            {
                return Err(format!("request option '{key}' cannot be forwarded safely"));
            }
            result[key] = value.clone();
        }
    }
    copy_options(request, &mut result, false);
    if !tools.is_empty() {
        result["tools"] = json!(tools);
    }
    if let Some(choice) = &request.tool_choice {
        result["tool_choice"] = super::request_encoder(Protocol::ChatCompletions)
            .expect("registered in ENCODERS")
            .encode_tool_choice(choice)?;
    }
    Ok(result)
}

fn reasoning_details(message: &Message) -> Option<&Vec<Value>> {
    message.content.iter().find_map(|block| match block {
        ContentBlock::ReasoningDetails { details } => Some(details),
        _ => None,
    })
}

pub(crate) fn encode_chat_message(message: &Message) -> Value {
    if matches!(message.role, Role::Tool)
        && let Some(ContentBlock::ToolResult {
            tool_call_id,
            content,
        }) = message.content.first()
    {
        return json!({
            "role":"tool",
            "tool_call_id":tool_call_id,
            "content":content.iter().filter_map(|b| if let ContentBlock::Text{text}=b {Some(text.as_str())} else {None}).collect::<Vec<_>>().join("\n")
        });
    }
    let assistant_message = matches!(message.role, Role::Assistant);
    let visible_content: Vec<&ContentBlock> = message
        .content
        .iter()
        .filter(|block| {
            !matches!(block, ContentBlock::ReasoningDetails { .. })
                && (!assistant_message || !matches!(block, ContentBlock::Reasoning { .. }))
        })
        .collect();
    let calls: Vec<Value> = message.content.iter().filter_map(|block| match block {
        ContentBlock::ToolCall {id,name,arguments} => Some(json!({"id":id,"type":"function","function":{"name":name,"arguments":arguments.to_string()}})), _ => None
    }).collect();
    // Content parts that carry no text must not reach the wire. A tool result
    // with empty output collapses to a bare empty string, which is not a valid
    // element of a content array: strict OpenAI-family validators answer HTTP
    // 400 naming `messages.N.content`. The part is dropped here and the empty
    // turn is replayed with the empty-string fallback below.
    let parts: Vec<Value> = visible_content
        .iter()
        .filter_map(|block| content_to_chat_request(block))
        .filter(|part| !chat_content_part_is_empty(part))
        .collect();
    let mut result = json!({"role":message.role.as_str()});
    if visible_content.len() == 1
        && let ContentBlock::Text { text } = visible_content[0]
    {
        result["content"] = json!(text);
    } else if !parts.is_empty() {
        result["content"] = json!(parts);
    } else if calls.is_empty() {
        // A turn with nothing to say keeps its position — dropping it would
        // break the role alternation upstreams enforce — and an empty content
        // array is rejected where the empty string is not. An assistant turn
        // that still carries tool calls omits content entirely, which is the
        // documented OpenAI shape for that message.
        result["content"] = json!("");
    }
    if assistant_message {
        let reasoning_content = message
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
        if !reasoning_content.is_empty() {
            result["reasoning_content"] = json!(reasoning_content);
        }
        if let Some(details) = reasoning_details(message) {
            result["reasoning_details"] = json!(details);
        }
    }
    if !calls.is_empty() {
        result["tool_calls"] = json!(calls);
    }
    if let Some(name) = &message.name {
        result["name"] = json!(name);
    }
    result
}

/// A tool result reached a canonical message as a content block, not necessarily
/// as a Chat `tool` turn. Emit one `tool` message per result so the upstream sees
/// the same `tool_call_id` pairing regardless of the client protocol; any other
/// blocks keep their original role in a separate turn.
pub(crate) fn encode_chat_messages(message: &Message) -> Vec<Value> {
    if !message
        .content
        .iter()
        .any(|block| matches!(block, ContentBlock::ToolResult { .. }))
    {
        return vec![encode_chat_message(message)];
    }
    let mut encoded = Vec::new();
    let mut pending: Vec<&ContentBlock> = Vec::new();
    for block in &message.content {
        if let ContentBlock::ToolResult {
            tool_call_id,
            content,
        } = block
        {
            flush_chat_text(message, &pending, &mut encoded);
            pending.clear();
            let output = content
                .iter()
                .filter_map(|block| {
                    if let ContentBlock::Text { text } = block {
                        Some(text.as_str())
                    } else {
                        None
                    }
                })
                .collect::<Vec<_>>()
                .join("\n");
            encoded.push(json!({
                "role":"tool",
                "tool_call_id":tool_call_id,
                "content":output
            }));
        } else {
            pending.push(block);
        }
    }
    flush_chat_text(message, &pending, &mut encoded);
    if encoded.is_empty() {
        encoded.push(encode_chat_message(message));
    }
    attach_chat_metadata(message, &mut encoded);
    encoded
}

fn flush_chat_text(message: &Message, blocks: &[&ContentBlock], encoded: &mut Vec<Value>) {
    if blocks.is_empty() {
        return;
    }
    let visible: Vec<&ContentBlock> = blocks
        .iter()
        .copied()
        .filter(|block| {
            !matches!(message.role, Role::Assistant)
                || !matches!(block, ContentBlock::Reasoning { .. })
        })
        .collect();
    if visible.len() == 1
        && let ContentBlock::Text { text } = visible[0]
        && !text.is_empty()
    {
        encoded.push(json!({
            "role": chat_text_role(message),
            "content": text
        }));
        return;
    }
    let parts: Vec<Value> = visible
        .iter()
        .filter_map(|block| content_to_chat_request(block))
        .filter(|part| !chat_content_part_is_empty(part))
        .collect();
    if parts.is_empty() {
        return;
    }
    encoded.push(json!({"role":chat_text_role(message),"content":parts}));
}

fn chat_text_role(message: &Message) -> &'static str {
    if matches!(message.role, Role::Tool) {
        "user"
    } else {
        message.role.as_str()
    }
}

fn attach_chat_metadata(message: &Message, encoded: &mut Vec<Value>) {
    let assistant = matches!(message.role, Role::Assistant);
    let calls: Vec<Value> = message
        .content
        .iter()
        .filter_map(|block| match block {
            ContentBlock::ToolCall {
                id,
                name,
                arguments,
            } => Some(json!({
                "id":id,
                "type":"function",
                "function":{"name":name,"arguments":arguments.to_string()}
            })),
            _ => None,
        })
        .collect();
    let reasoning = message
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
    let details = reasoning_details(message);
    if calls.is_empty() && reasoning.is_empty() && details.is_none() && message.name.is_none() {
        return;
    }
    if !encoded
        .iter()
        .any(|value| value.get("role").and_then(Value::as_str) != Some("tool"))
    {
        if !assistant {
            return;
        }
        encoded.insert(0, json!({"role":"assistant"}));
    }
    let Some(target) = encoded
        .iter_mut()
        .find(|value| value.get("role").and_then(Value::as_str) != Some("tool"))
    else {
        return;
    };
    if assistant {
        if !calls.is_empty() {
            target["tool_calls"] = json!(calls);
        }
        if !reasoning.is_empty() {
            target["reasoning_content"] = json!(reasoning);
        }
        if let Some(details) = details {
            target["reasoning_details"] = json!(details);
        }
    }
    if let Some(name) = &message.name {
        target["name"] = json!(name);
    }
}

/// True when a Chat Completions content part encodes no text at all.
///
/// Strict OpenAI-family validators reject both a bare empty string and an empty
/// text part inside a `content` array, so neither may be emitted. Only exactly
/// empty text is treated as empty: whitespace is a deliberate payload the
/// caller chose to send.
pub(crate) fn chat_content_part_is_empty(part: &Value) -> bool {
    match part {
        Value::String(text) => text.is_empty(),
        Value::Object(object) => {
            object.get("type").and_then(Value::as_str) == Some("text")
                && object.get("text").and_then(Value::as_str) == Some("")
        }
        _ => false,
    }
}

pub(crate) fn content_to_chat(block: &ContentBlock) -> Option<Value> {
    match block {
        ContentBlock::Text { text } => Some(json!({"type":"text","text":text})),
        ContentBlock::Image { url, detail } => {
            let mut image_url = json!({"url":url});
            if let Some(detail) = detail {
                image_url["detail"] = json!(detail);
            }
            Some(json!({"type":"image_url","image_url":image_url}))
        }
        ContentBlock::GeneratedImage { data, media_type } => Some(
            json!({"type":"image_url","image_url":{"url":format!("data:{media_type};base64,{data}")}}),
        ),
        ContentBlock::Document { .. } => None,
        ContentBlock::ToolResult { content, .. } => {
            // A tool_result decoded from an Anthropic-style user message must
            // not reach Chat Completions as a bare string inside a content
            // array: strict OpenAI-family validators answer HTTP 400 ("invalid
            // request error") because only objects and the legacy bare-string
            // content field are valid parts. Every non-empty turn of text
            // becomes a text part; an entirely empty result stays an empty
            // string part so the turn is not silently dropped.
            let text = content
                .iter()
                .filter_map(|b| {
                    if let ContentBlock::Text { text } = b {
                        Some(text.as_str())
                    } else {
                        None
                    }
                })
                .collect::<Vec<_>>()
                .join("\n");
            Some(json!({"type":"text","text":text}))
        }
        ContentBlock::Reasoning { text } => Some(json!({"type":"text","text":text})),
        ContentBlock::Thinking { .. } | ContentBlock::RedactedThinking { .. } => None,
        ContentBlock::ToolCall { .. } | ContentBlock::ReasoningDetails { .. } => None,
    }
}

pub(crate) fn content_to_chat_request(block: &ContentBlock) -> Option<Value> {
    match block {
        ContentBlock::Thinking { .. } | ContentBlock::RedactedThinking { .. } => {
            Some(internal_thinking_block(block))
        }
        _ => content_to_chat(block),
    }
}
