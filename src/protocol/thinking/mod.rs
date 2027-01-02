//! Thinking blocks: parsing in [`parse`], rewriting in [`rewrite`].
//!
//! Rewriting is dispatched through the [`ThinkingRewriter`] trait: every
//! upstream protocol declares its `(messages_key, content_key,
//! preserve_empty)` row once in [`REWRITERS`], and
//! [`finalize_thinking_payload`] resolves the row without naming any
//! protocol. Google's extra `systemInstruction` cleanup is the single
//! documented exception, expressed as a trait method default.

pub(crate) mod parse;
pub(crate) mod rewrite;

use super::*;

/// Per-protocol thinking rewrite behaviour.
pub(crate) trait ThinkingRewriter: Sync {
    /// `(messages_key, content_key, preserve_empty_field)` for the encoded
    /// request body of this protocol.
    fn message_fields(&self) -> (&'static str, &'static str, Option<&'static str>);
    /// Whether an assistant-role message rewrites `input_text` blocks to
    /// `output_text` (Responses only; every other protocol ignores role).
    fn assistant_output_text(&self) -> bool {
        false
    }
    /// Extra cleanup after the standard rewrite (Google removes an emptied
    /// `systemInstruction` object; all other protocols do nothing).
    fn finalize_extra(&self, _body: &mut Value, _handling: ThinkingHandling<'_>) -> bool {
        false
    }
    /// Wire block for a preserved `thinking` marker. `assistant_message`
    /// only matters to Responses (`output_text` vs `input_text`).
    fn preserve_block(&self, marker: &Value, thinking: &str, assistant_message: bool) -> Value;
    /// Wire block for a preserved `redacted_thinking` marker, if this
    /// protocol can represent one (Messages only).
    fn preserve_redacted(&self, _marker: &Value) -> Option<Value> {
        None
    }
    /// Wire block for override text. Replacement text must not be emitted
    /// as a signed thinking block: upstream signatures are opaque and
    /// become invalid as soon as their text changes.
    fn override_block(&self, text: &str, assistant_message: bool) -> Value;
}

struct ChatRewriter;
struct MessagesRewriter;
struct ResponsesRewriter;
struct GoogleRewriter;

impl ThinkingRewriter for ChatRewriter {
    fn message_fields(&self) -> (&'static str, &'static str, Option<&'static str>) {
        ("messages", "content", Some("tool_calls"))
    }
    fn preserve_block(&self, _marker: &Value, thinking: &str, _assistant: bool) -> Value {
        json!({"type":"text","text":thinking})
    }
    fn override_block(&self, text: &str, _assistant: bool) -> Value {
        json!({"type":"text","text":text})
    }
}

impl ThinkingRewriter for MessagesRewriter {
    fn message_fields(&self) -> (&'static str, &'static str, Option<&'static str>) {
        ("messages", "content", None)
    }
    fn preserve_block(&self, marker: &Value, thinking: &str, _assistant: bool) -> Value {
        let mut preserved = json!({"type":"thinking","thinking":thinking});
        if let Some(signature) = marker.get("signature") {
            preserved["signature"] = signature.clone();
        }
        rewrite::copy_thinking_extra(marker, &mut preserved);
        preserved
    }
    fn preserve_redacted(&self, marker: &Value) -> Option<Value> {
        marker.get("data").and_then(Value::as_str).map(|data| {
            let mut preserved = json!({"type":"redacted_thinking","data":data});
            rewrite::copy_thinking_extra(marker, &mut preserved);
            preserved
        })
    }
    fn override_block(&self, text: &str, _assistant: bool) -> Value {
        json!({"type":"text","text":text})
    }
}

impl ThinkingRewriter for ResponsesRewriter {
    fn message_fields(&self) -> (&'static str, &'static str, Option<&'static str>) {
        ("input", "content", None)
    }
    fn assistant_output_text(&self) -> bool {
        true
    }
    fn preserve_block(&self, _marker: &Value, thinking: &str, assistant: bool) -> Value {
        json!({
            "type": if assistant { "output_text" } else { "input_text" },
            "text": thinking
        })
    }
    fn override_block(&self, text: &str, assistant: bool) -> Value {
        json!({
            "type": if assistant { "output_text" } else { "input_text" },
            "text": text
        })
    }
}

impl ThinkingRewriter for GoogleRewriter {
    fn message_fields(&self) -> (&'static str, &'static str, Option<&'static str>) {
        ("contents", "parts", Some("functionCall"))
    }
    fn preserve_block(&self, _marker: &Value, thinking: &str, _assistant: bool) -> Value {
        json!({"text":thinking})
    }
    fn override_block(&self, text: &str, _assistant: bool) -> Value {
        json!({"text":text})
    }
    fn finalize_extra(&self, body: &mut Value, handling: ThinkingHandling<'_>) -> bool {
        let remove_system_instruction =
            body.get_mut("systemInstruction")
                .is_some_and(|instruction| {
                    let removed = rewrite::rewrite_content_blocks(
                        instruction.get_mut("parts"),
                        UpstreamProtocol::GoogleGenerateContent,
                        handling,
                        false,
                    );
                    removed
                        && instruction
                            .get("parts")
                            .and_then(Value::as_array)
                            .is_some_and(Vec::is_empty)
                });
        if remove_system_instruction && let Some(object) = body.as_object_mut() {
            object.remove("systemInstruction");
        }
        false
    }
}

/// Static registry: the single dispatch table from upstream protocol to its
/// thinking rewriter. A new protocol registers one row here.
static REWRITERS: &[(UpstreamProtocol, &dyn ThinkingRewriter)] = &[
    (UpstreamProtocol::ChatCompletions, &ChatRewriter),
    (UpstreamProtocol::Messages, &MessagesRewriter),
    (UpstreamProtocol::Responses, &ResponsesRewriter),
    (UpstreamProtocol::GoogleGenerateContent, &GoogleRewriter),
];

pub(crate) fn thinking_rewriter(
    protocol: UpstreamProtocol,
) -> Option<&'static dyn ThinkingRewriter> {
    REWRITERS
        .iter()
        .find(|(candidate, _)| *candidate == protocol)
        .map(|(_, rewriter)| *rewriter)
}

pub(crate) fn finalize_thinking_payload(
    body: &mut Value,
    protocol: UpstreamProtocol,
    handling: ThinkingHandling<'_>,
) -> Result<(), String> {
    let rewriter = thinking_rewriter(protocol)
        .ok_or_else(|| format!("thinking rewrite is not registered for {protocol:?}"))?;
    let (messages_key, content_key, preserve_empty) = rewriter.message_fields();
    let messages = body.get_mut(messages_key);
    let request_is_empty = rewrite::rewrite_messages_field_dyn(
        messages,
        content_key,
        preserve_empty,
        protocol,
        handling,
        rewriter.assistant_output_text(),
    );
    let extra_empty = rewriter.finalize_extra(body, handling);
    if matches!(handling, ThinkingHandling::Remove) && (request_is_empty || extra_empty) {
        return Err("removing thinking blocks left no provider messages".to_owned());
    }
    Ok(())
}

#[cfg(test)]
pub(crate) use parse::INTERNAL_THINKING_BLOCK_TYPE;
pub(crate) use parse::{
    contains_thinking_block, internal_thinking_block, parse_reasoning_content,
    parse_reasoning_details, parse_responses_reasoning_item,
};
