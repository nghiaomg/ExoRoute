//! Gemini client stream frames for `streamGenerateContent?alt=sse`. Each
//! `GenerateContentResponse` chunk is one `data:` event. Gemini has no start
//! event and no `[DONE]` sentinel: the final chunk carries the finish reason
//! and usage metadata.

use super::encode::ClientStreamEncoder;
use super::google::GoogleStreamToolCall;
use super::*;

pub(super) struct GeminiStreamEncoder;

fn sse_chunk(chunk: Value) -> String {
    format!("data: {chunk}\n\n")
}

impl ClientStreamEncoder for GeminiStreamEncoder {
    fn stream_start(&self, _id: &str, _model: &str) -> String {
        String::new()
    }

    fn stream_text(&self, id: &str, model: &str, text: &str) -> String {
        sse_chunk(json!({
            "candidates": [{"content": {"role": "model", "parts": [{"text": text}]}, "index": 0}],
            "modelVersion": model,
            "responseId": id,
        }))
    }

    fn stream_finish(
        &self,
        id: &str,
        model: &str,
        finish_reason: &str,
        usage: Option<(u64, u64, u64, u64)>,
        _cost_micro_usd: Option<i64>,
        _response_output: Option<&[Value]>,
    ) -> String {
        let mut chunk = json!({
            "candidates": [{
                "content": {"role": "model", "parts": []},
                "finishReason": crate::protocol::gemini_finish_reason(finish_reason),
                "index": 0
            }],
            "modelVersion": model,
            "responseId": id,
        });
        if let Some((input_tokens, output_tokens, cached_tokens, cache_input_tokens)) = usage {
            chunk["usageMetadata"] = crate::protocol::gemini_usage_metadata(
                input_tokens,
                output_tokens,
                cached_tokens,
                cache_input_tokens,
            );
        }
        sse_chunk(chunk)
    }

    fn stream_error(&self, message: &str) -> String {
        sse_chunk(json!({"error": {"code": 500, "message": message, "status": "INTERNAL"}}))
    }

    /// Gemini delivers a function call as one whole `functionCall` part, so the
    /// call is emitted once its arguments are complete, never as fragments.
    fn tool_call_events(
        &self,
        call: &GoogleStreamToolCall,
        _index: usize,
        response_id: &str,
        model: &str,
        _has_response_text: bool,
        _message_text_started: bool,
        _arguments: &str,
    ) -> (Vec<Bytes>, Option<Value>) {
        let chunk = json!({
            "candidates": [{
                "content": {
                    "role": "model",
                    "parts": [{"functionCall": {"id": call.id, "name": call.name, "args": call.arguments}}]
                },
                "index": 0
            }],
            "modelVersion": model,
            "responseId": response_id,
        });
        (vec![Bytes::from(sse_chunk(chunk))], None)
    }
}
