//! Thinking-block parsing: canonical reasoning text and internal markers.
use super::*;

pub(super) const MAX_REASONING_CONTENT_BYTES: usize = 4 * 1024 * 1024;

pub(crate) fn parse_reasoning_content(value: Option<&Value>) -> Result<Option<String>, String> {
    let Some(value) = value else {
        return Ok(None);
    };
    match value {
        Value::Null => Ok(None),
        Value::String(text) => {
            if text.len() > MAX_REASONING_CONTENT_BYTES {
                return Err("reasoning_content exceeds the 4 MiB limit".to_owned());
            }
            if text.is_empty() {
                Ok(None)
            } else {
                Ok(Some(text.clone()))
            }
        }
        _ => Err("reasoning_content must be a string".to_owned()),
    }
}

pub(crate) fn parse_responses_reasoning_item(item: &Value) -> Result<Vec<ContentBlock>, String> {
    let mut content = Vec::new();
    for field in ["content", "summary"] {
        if let Some(parts) = item.get(field).and_then(Value::as_array) {
            for part in parts {
                if matches!(
                    part.get("type").and_then(Value::as_str),
                    Some("reasoning_text" | "summary_text")
                ) && let Some(text) = parse_reasoning_content(part.get("text"))?
                {
                    content.push(ContentBlock::Reasoning { text });
                }
            }
        }
    }
    Ok(content)
}

pub(crate) fn contains_thinking_block(block: &ContentBlock) -> bool {
    match block {
        ContentBlock::Thinking { .. } | ContentBlock::RedactedThinking { .. } => true,
        ContentBlock::ToolResult { content, .. } => content.iter().any(contains_thinking_block),
        _ => false,
    }
}

pub(crate) const INTERNAL_THINKING_BLOCK_TYPE: &str = "__exoroute_internal_thinking_block";

pub(crate) fn internal_thinking_block(block: &ContentBlock) -> Value {
    match block {
        ContentBlock::Thinking {
            thinking,
            signature,
            extra,
        } => {
            let mut marker = json!({
                "type": INTERNAL_THINKING_BLOCK_TYPE,
                "kind": "thinking",
                "thinking": thinking,
                "extra": extra,
            });
            if let Some(signature) = signature {
                marker["signature"] = json!(signature);
            }
            marker
        }
        ContentBlock::RedactedThinking { data, extra } => json!({
            "type": INTERNAL_THINKING_BLOCK_TYPE,
            "kind": "redacted_thinking",
            "data": data,
            "extra": extra,
        }),
        _ => Value::Null,
    }
}

pub(crate) fn parse_reasoning_details(value: Option<&Value>) -> Result<Option<Vec<Value>>, String> {
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Array(details)) if details.iter().all(Value::is_object) => {
            Ok((!details.is_empty()).then(|| details.clone()))
        }
        Some(_) => Err("reasoning_details must be an array of objects".to_owned()),
    }
}
