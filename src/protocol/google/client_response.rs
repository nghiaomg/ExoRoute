//! Canonical responses as Gemini `GenerateContentResponse` JSON. The gateway's
//! stream encoder reuses the finish-reason and usage shapes defined here so the
//! final streamed chunk and the non-streaming body agree field for field.

use super::*;

pub(crate) fn encode_response(response: &CanonicalResponse) -> Value {
    let mut body = json!({
        "candidates": [{
            "content": {"role": "model", "parts": response_parts(&response.message.content)},
            "finishReason": gemini_finish_reason(&response.finish_reason),
            "index": 0
        }],
        "modelVersion": response.model,
        "responseId": response.id,
    });
    if let Some(usage) = &response.usage {
        body["usageMetadata"] = gemini_usage_metadata(
            usage.input_tokens,
            usage.output_tokens,
            usage.cached_tokens,
            usage.cache_input_tokens,
        );
    }
    body
}

/// Reasoning blocks are omitted: the Gemini client surface only emits thought
/// parts when a client asks for them, and this surface does not model that.
fn response_parts(content: &[ContentBlock]) -> Vec<Value> {
    content
        .iter()
        .filter_map(|block| match block {
            ContentBlock::Text { text } => Some(json!({"text": text})),
            ContentBlock::ToolCall {
                id,
                name,
                arguments,
            } => Some(json!({"functionCall": {"id": id, "name": name, "args": arguments}})),
            ContentBlock::GeneratedImage { data, media_type } => {
                Some(json!({"inlineData": {"mimeType": media_type, "data": data}}))
            }
            _ => None,
        })
        .collect()
}

pub(crate) fn gemini_finish_reason(reason: &str) -> &'static str {
    match reason {
        "stop" | "tool_calls" => "STOP",
        "length" => "MAX_TOKENS",
        "content_filter" => "SAFETY",
        _ => "OTHER",
    }
}

/// Gemini counts the cached subset inside `promptTokenCount`, which matches the
/// canonical inclusive input total used by the other client encoders.
pub(crate) fn gemini_usage_metadata(
    input_tokens: u64,
    output_tokens: u64,
    cached_tokens: u64,
    cache_input_tokens: u64,
) -> Value {
    let prompt_tokens = inclusive_input_tokens(input_tokens, cache_input_tokens);
    json!({
        "promptTokenCount": prompt_tokens,
        "cachedContentTokenCount": cached_tokens,
        "candidatesTokenCount": output_tokens,
        "totalTokenCount": prompt_tokens.saturating_add(output_tokens),
    })
}
