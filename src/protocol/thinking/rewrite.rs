//! Thinking-block rewriting behind the codec registry.
//!
//! This module owns the marker-retention walk only: which wire block a
//! marker becomes is decided by the `ThinkingRewriter` implementation for
//! the protocol, never by a match here.

use super::super::*;
use super::parse::INTERNAL_THINKING_BLOCK_TYPE;

/// Rewrites only provider content-block arrays. Do not recursively walk a full
/// request: tool arguments are arbitrary user JSON and may contain objects that
/// happen to resemble the private marker.
pub(crate) fn rewrite_messages_field_dyn(
    messages: Option<&mut Value>,
    content_key: &str,
    preserve_empty_field: Option<&str>,
    protocol: UpstreamProtocol,
    handling: ThinkingHandling<'_>,
    assistant_output_text: bool,
) -> bool {
    let Some(Value::Array(messages)) = messages else {
        return false;
    };
    let rewriter = super::thinking_rewriter(protocol);
    let mut removed_any = false;
    messages.retain_mut(|message| {
        let Some(object) = message.as_object_mut() else {
            return true;
        };
        let assistant_message = assistant_output_text
            && object.get("role").and_then(Value::as_str) == Some("assistant");
        let removed = rewrite_content_blocks_dyn(
            object.get_mut(content_key),
            rewriter,
            handling,
            assistant_message,
        );
        removed_any |= removed;
        let content_is_empty = removed
            && object
                .get(content_key)
                .and_then(Value::as_array)
                .is_some_and(Vec::is_empty);
        !(content_is_empty && preserve_empty_field.is_none_or(|field| !object.contains_key(field)))
    });
    removed_any && messages.is_empty()
}

pub(crate) fn rewrite_content_blocks(
    blocks: Option<&mut Value>,
    protocol: UpstreamProtocol,
    handling: ThinkingHandling<'_>,
    assistant_message: bool,
) -> bool {
    rewrite_content_blocks_dyn(
        blocks,
        super::thinking_rewriter(protocol),
        handling,
        assistant_message,
    )
}

fn rewrite_content_blocks_dyn(
    blocks: Option<&mut Value>,
    rewriter: Option<&'static dyn super::ThinkingRewriter>,
    handling: ThinkingHandling<'_>,
    assistant_message: bool,
) -> bool {
    let Some(Value::Array(blocks)) = blocks else {
        return false;
    };
    let Some(rewriter) = rewriter else {
        return false;
    };
    let mut removed_any = false;
    blocks.retain_mut(|block| {
        if block.get("type").and_then(Value::as_str) != Some(INTERNAL_THINKING_BLOCK_TYPE) {
            return true;
        }
        let replacement = match handling {
            ThinkingHandling::Remove => None,
            ThinkingHandling::Preserve => match block.get("kind").and_then(Value::as_str) {
                Some("thinking") => {
                    let Some(thinking) = block.get("thinking").and_then(Value::as_str) else {
                        removed_any = true;
                        return false;
                    };
                    Some(rewriter.preserve_block(block, thinking, assistant_message))
                }
                Some("redacted_thinking") => rewriter.preserve_redacted(block),
                None | Some(_) => None,
            },
            ThinkingHandling::Override(thinking) => {
                Some(rewriter.override_block(thinking, assistant_message))
            }
        };
        match replacement {
            Some(replacement) => {
                *block = replacement;
                true
            }
            None => {
                removed_any = true;
                false
            }
        }
    });
    removed_any
}

pub(crate) fn copy_thinking_extra(source: &Value, target: &mut Value) {
    if let (Some(extra), Some(target)) = (
        source.get("extra").and_then(Value::as_object),
        target.as_object_mut(),
    ) {
        target.extend(
            extra
                .iter()
                .map(|(key, value)| (key.clone(), value.clone())),
        );
    }
}
