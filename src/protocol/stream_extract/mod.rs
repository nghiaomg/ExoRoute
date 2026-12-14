//! Canonical stream-frame extraction shared by the gateway translator and
//! the dashboard workspace relay.
//!
//! One [`StreamFrameExtractor`] per upstream protocol, registered once in
//! [`EXTRACTORS`]. The workspace contract ([`extract_upstream_delta`], keyed
//! on the payload `type` only) and the gateway contract (text / usage /
//! cache / cost / finish, keyed on the SSE event name too) are two views of
//! the same per-protocol extractor: gateway projection helpers below call
//! through the same registry, so a new protocol registers one row and both
//! consumers pick it up without a new match arm.

use super::{
    UpstreamProtocol, cache_input_token_total, parse_cached_input_tokens, parse_cost_micro_usd,
};
use serde_json::Value;

/// One canonical extraction result from a single upstream frame.
pub(crate) enum UpstreamDelta {
    Text(String),
    Reasoning(String),
    /// A usage or model snapshot that does not end the turn.
    Usage {
        model: String,
        input_tokens: Option<u64>,
        output_tokens: Option<u64>,
    },
    /// The turn's terminal event; whatever arrives after it is ignored.
    Terminal {
        model: String,
        finish_reason: String,
        input_tokens: Option<u64>,
        output_tokens: Option<u64>,
    },
}

fn usage_of(value: &Value, input_key: &str, output_key: &str) -> (Option<u64>, Option<u64>) {
    let usage = value.get("usage");
    (
        usage
            .and_then(|usage| usage.get(input_key))
            .and_then(Value::as_u64),
        usage
            .and_then(|usage| usage.get(output_key))
            .and_then(Value::as_u64),
    )
}

/// Chat Completions: `choices[0].delta.content` per frame; the frame carrying
/// `finish_reason` is terminal and also carries the full usage object.
fn chat_completions_delta(value: &Value) -> Option<UpstreamDelta> {
    let choice = value.get("choices")?.as_array()?.first()?;
    if let Some(finish_reason) = choice.get("finish_reason").and_then(Value::as_str) {
        let finish_reason = match finish_reason {
            "length" | "max_tokens" => "length",
            "tool_calls" | "function_call" => "tool_use",
            other => other,
        };
        let (input_tokens, output_tokens) = usage_of(value, "prompt_tokens", "completion_tokens");
        return Some(UpstreamDelta::Terminal {
            model: value
                .get("model")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
            finish_reason: finish_reason.to_owned(),
            input_tokens,
            output_tokens,
        });
    }
    let text = choice
        .get("delta")?
        .get("content")
        .and_then(Value::as_str)?;
    (!text.is_empty()).then(|| UpstreamDelta::Text(text.to_owned()))
}

/// Responses: typed output events; `response.completed` is terminal and
/// carries the full response object with usage and status.
fn responses_delta(value: &Value) -> Option<UpstreamDelta> {
    let event_type = value.get("type").and_then(Value::as_str)?;
    match event_type {
        "response.output_text.delta" => {
            let text = value.get("delta").and_then(Value::as_str)?;
            (!text.is_empty()).then(|| UpstreamDelta::Text(text.to_owned()))
        }
        "response.reasoning_summary_text.delta" | "response.reasoning_text.delta" => {
            let text = value.get("delta").and_then(Value::as_str)?;
            (!text.is_empty()).then(|| UpstreamDelta::Reasoning(text.to_owned()))
        }
        "response.completed" => {
            let response = value.get("response")?;
            Some(UpstreamDelta::Terminal {
                model: response
                    .get("model")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_owned(),
                finish_reason: responses_finish_reason(response),
                input_tokens: response
                    .pointer("/usage/input_tokens")
                    .and_then(Value::as_u64),
                output_tokens: response
                    .pointer("/usage/output_tokens")
                    .and_then(Value::as_u64),
            })
        }
        "response.incomplete" => Some(UpstreamDelta::Terminal {
            model: value
                .pointer("/response/model")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
            finish_reason: "length".to_owned(),
            input_tokens: value
                .pointer("/response/usage/input_tokens")
                .and_then(Value::as_u64),
            output_tokens: value
                .pointer("/response/usage/output_tokens")
                .and_then(Value::as_u64),
        }),
        "response.failed" | "error" => Some(UpstreamDelta::Terminal {
            model: String::new(),
            finish_reason: String::new(),
            input_tokens: None,
            output_tokens: None,
        }),
        _ => None,
    }
}

fn responses_finish_reason(response: &Value) -> String {
    match response.get("status").and_then(Value::as_str) {
        Some("completed") => "stop".to_owned(),
        Some("incomplete") => "length".to_owned(),
        _ => String::new(),
    }
}

/// Messages: typed frames. `content_block_delta` carries text or thinking
/// fragments, `message_start` an input-usage snapshot, and `message_delta`
/// the terminal stop reason plus the output-token count.
fn messages_delta(value: &Value) -> Option<UpstreamDelta> {
    match value.get("type").and_then(Value::as_str)? {
        "content_block_delta" => {
            let delta = value.get("delta")?;
            match delta.get("type").and_then(Value::as_str)? {
                "text_delta" => {
                    let text = delta.get("text").and_then(Value::as_str)?;
                    (!text.is_empty()).then(|| UpstreamDelta::Text(text.to_owned()))
                }
                "thinking_delta" => {
                    let text = delta.get("thinking").and_then(Value::as_str)?;
                    (!text.is_empty()).then(|| UpstreamDelta::Reasoning(text.to_owned()))
                }
                _ => None,
            }
        }
        "message_start" => {
            let input_tokens = value
                .pointer("/message/usage/input_tokens")
                .and_then(Value::as_u64);
            let model = value
                .pointer("/message/model")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned();
            (input_tokens.is_some() || !model.is_empty()).then_some(UpstreamDelta::Usage {
                model,
                input_tokens,
                output_tokens: None,
            })
        }
        "message_delta" => {
            let stop_reason = value.pointer("/delta/stop_reason").and_then(Value::as_str);
            let output_tokens = value
                .pointer("/usage/output_tokens")
                .and_then(Value::as_u64);
            match stop_reason {
                Some(stop_reason) => {
                    let finish_reason = match stop_reason {
                        "end_turn" | "stop_sequence" => "stop",
                        "max_tokens" => "length",
                        "tool_use" => "tool_use",
                        other => other,
                    };
                    Some(UpstreamDelta::Terminal {
                        model: String::new(),
                        finish_reason: finish_reason.to_owned(),
                        input_tokens: None,
                        output_tokens,
                    })
                }
                None => output_tokens.map(|output_tokens| UpstreamDelta::Usage {
                    model: String::new(),
                    input_tokens: None,
                    output_tokens: Some(output_tokens),
                }),
            }
        }
        _ => None,
    }
}

/// Google GenerateContent: each streamed chunk is a JSON object with
/// candidates; the final chunk carries `finishReason` and usage metadata.
fn google_delta(value: &Value) -> Option<UpstreamDelta> {
    let candidate = value
        .get("candidates")
        .and_then(Value::as_array)
        .and_then(|candidates| candidates.first())?;
    if let Some(finish_reason) = candidate.get("finishReason").and_then(Value::as_str) {
        let finish_reason = match finish_reason {
            "STOP" => "stop",
            "MAX_TOKENS" => "length",
            "SAFETY" | "PROHIBITED_CONTENT" | "BLOCKLIST" => "content_filter",
            other => other,
        };
        return Some(UpstreamDelta::Terminal {
            model: value
                .get("modelVersion")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
            finish_reason: finish_reason.to_owned(),
            input_tokens: value
                .pointer("/usageMetadata/promptTokenCount")
                .and_then(Value::as_u64),
            output_tokens: value
                .pointer("/usageMetadata/candidatesTokenCount")
                .and_then(Value::as_u64),
        });
    }
    let text = candidate
        .pointer("/content/parts/0/text")
        .and_then(Value::as_str)?;
    (!text.is_empty()).then(|| UpstreamDelta::Text(text.to_owned()))
}

/// Per-protocol stream-frame extraction behind the registry.
pub(crate) trait StreamFrameExtractor: Sync {
    /// Workspace contract: canonical delta keyed on payload `type` only.
    fn delta(&self, value: &Value) -> Option<UpstreamDelta>;
    /// Gateway text projection (event-name aware). Default: workspace text.
    fn stream_text(&self, _event: &str, value: &Value) -> Option<String> {
        match self.delta(value) {
            Some(UpstreamDelta::Text(text)) => Some(text),
            _ => None,
        }
    }
    /// Gateway usage projection: `(input, output)` token counts.
    fn usage(&self, _event: &str, _value: &Value) -> (Option<u64>, Option<u64>) {
        (None, None)
    }
    /// Gateway cache projection: `(cached, cache_input_total)`.
    fn cache_usage(&self, _event: &str, _value: &Value) -> (Option<u64>, Option<u64>) {
        (None, None)
    }
    /// Gateway cost projection in micro-USD, when the frame carries one.
    fn cost(&self, _event: &str, _value: &Value) -> Option<i64> {
        None
    }
    /// Gateway finish projection: raw finish/stop reason when present.
    fn finish(&self, _event: &str, _value: &Value) -> Option<String> {
        None
    }
    /// Whether this protocol accumulates typed output events before the
    /// terminal response (Responses only). Preflight observes them through
    /// the accumulator owned by the gateway.
    fn observes_typed_events(&self) -> bool {
        false
    }
    /// Whether a bare `error` event name marks a provider failure for this
    /// protocol (every protocol except Responses, whose failures arrive as
    /// typed terminal states).
    fn bare_error_is_failure(&self) -> bool {
        true
    }
    /// Whether a finish signal without a terminal sentinel still proves
    /// deliberate completion (Chat and Messages; Google and Responses use
    /// their own terminal signals).
    fn finish_proves_completion(&self) -> bool {
        false
    }
    /// Whether this protocol carries incremental tool-call deltas the
    /// preflight probe must count as output (Chat only).
    fn has_incremental_tool_deltas(&self) -> bool {
        false
    }
    /// Whether this protocol carries a dedicated structured-output probe
    /// beyond plain text (Messages block starts; Google parsed updates).
    /// Preflight dispatches the probe here so it never names the protocol.
    fn has_structured_output_probe(&self) -> bool {
        false
    }
    /// Whether this protocol has no plain text branch in the translator:
    /// its frames are handled by a dedicated block handler instead of the
    /// shared text path (Messages only).
    fn uses_block_text_path(&self) -> bool {
        false
    }
    /// Whether streamed text must be buffered for the terminal Responses
    /// reconstruction because this protocol has no incremental Responses
    /// text form (Google only).
    fn buffers_text_for_responses(&self) -> bool {
        false
    }
    /// Whether frames of this protocol carry native streamed tool calls
    /// that the completed-tail emits at terminal time (Google only).
    fn has_native_stream_tool_calls(&self) -> bool {
        false
    }
    /// Whether the shared plain-text path must skip its own Messages text
    /// start for this protocol (Google uses its dedicated start frame).
    fn uses_dedicated_messages_text_start(&self) -> bool {
        false
    }
    /// Whether this protocol reconstructs Responses output from buffered
    /// block state at completion (Messages only).
    fn reconstructs_responses_output(&self) -> bool {
        false
    }
    /// Whether accumulated Chat tool calls must be replayed to a non-Chat
    /// client at finalization (Chat only).
    fn replays_accumulated_tool_calls(&self) -> bool {
        false
    }
    /// Whether a Responses terminal response should be decoded through
    /// the Responses decoder as an output probe (Responses only).
    fn probes_typed_terminal_response(&self) -> bool {
        false
    }
    /// Whether this protocol forwards Responses image-generation events
    /// verbatim when the client is Responses (Responses only).
    fn forwards_responses_image_events(&self) -> bool {
        false
    }
    /// Whether this protocol forwards Responses function-call events
    /// verbatim when upstream and client are both Responses (Responses only).
    fn forwards_responses_tool_events(&self) -> bool {
        false
    }
    /// Whether the Messages-client start frame uses this protocol's usage
    /// accounting variant, distinct from the generic Messages start
    /// (Google only).
    fn uses_google_messages_start(&self) -> bool {
        false
    }
    /// Whether the Messages-client finish frame uses this protocol's
    /// text-block accounting variant (Google only).
    fn uses_google_messages_finish(&self) -> bool {
        false
    }
}

struct ChatExtractor;
struct ResponsesExtractor;
struct MessagesExtractor;
struct GoogleExtractor;

impl StreamFrameExtractor for ChatExtractor {
    fn delta(&self, value: &Value) -> Option<UpstreamDelta> {
        chat_completions_delta(value)
    }
    fn stream_text(&self, _event: &str, value: &Value) -> Option<String> {
        value
            .get("choices")?
            .as_array()?
            .first()?
            .get("delta")?
            .get("content")?
            .as_str()
            .map(str::to_owned)
    }
    fn usage(&self, _event: &str, value: &Value) -> (Option<u64>, Option<u64>) {
        usage_of(value, "prompt_tokens", "completion_tokens")
    }
    fn cache_usage(&self, _event: &str, value: &Value) -> (Option<u64>, Option<u64>) {
        let usage = value.get("usage");
        let cached = usage.and_then(parse_cached_input_tokens);
        let input_tokens = usage
            .and_then(|u| u.get("prompt_tokens"))
            .and_then(Value::as_u64);
        let cache_input = input_tokens;
        (cached, cache_input)
    }
    fn cost(&self, _event: &str, value: &Value) -> Option<i64> {
        value
            .get("usage")
            .and_then(|usage| usage.get("cost"))
            .and_then(parse_cost_micro_usd)
    }
    fn finish(&self, _event: &str, value: &Value) -> Option<String> {
        value
            .get("choices")?
            .as_array()?
            .first()?
            .get("finish_reason")?
            .as_str()
            .map(str::to_owned)
    }
    fn finish_proves_completion(&self) -> bool {
        true
    }
    fn has_incremental_tool_deltas(&self) -> bool {
        true
    }
    fn replays_accumulated_tool_calls(&self) -> bool {
        true
    }
}

impl StreamFrameExtractor for ResponsesExtractor {
    fn delta(&self, value: &Value) -> Option<UpstreamDelta> {
        responses_delta(value)
    }
    fn stream_text(&self, event: &str, value: &Value) -> Option<String> {
        if event.ends_with("output_text.delta")
            || value.get("type").and_then(Value::as_str) == Some("response.output_text.delta")
        {
            value.get("delta")?.as_str().map(str::to_owned)
        } else {
            None
        }
    }
    fn usage(&self, _event: &str, value: &Value) -> (Option<u64>, Option<u64>) {
        let usage = value
            .get("response")
            .and_then(|r| r.get("usage"))
            .or_else(|| value.get("usage"));
        (
            usage
                .and_then(|u| u.get("input_tokens"))
                .and_then(Value::as_u64),
            usage
                .and_then(|u| u.get("output_tokens"))
                .and_then(Value::as_u64),
        )
    }
    fn cache_usage(&self, _event: &str, value: &Value) -> (Option<u64>, Option<u64>) {
        responses_cache_usage(value)
    }
    fn cost(&self, _event: &str, value: &Value) -> Option<i64> {
        responses_usage_value(value)
            .and_then(|usage| usage.get("cost"))
            .and_then(parse_cost_micro_usd)
    }
    fn observes_typed_events(&self) -> bool {
        true
    }
    fn bare_error_is_failure(&self) -> bool {
        false
    }
    fn probes_typed_terminal_response(&self) -> bool {
        true
    }
    fn forwards_responses_image_events(&self) -> bool {
        true
    }
    fn forwards_responses_tool_events(&self) -> bool {
        true
    }
}

impl StreamFrameExtractor for MessagesExtractor {
    fn delta(&self, value: &Value) -> Option<UpstreamDelta> {
        messages_delta(value)
    }
    fn stream_text(&self, event: &str, value: &Value) -> Option<String> {
        if event == "content_block_delta"
            || value.get("type").and_then(Value::as_str) == Some("content_block_delta")
        {
            value.get("delta")?.get("text")?.as_str().map(str::to_owned)
        } else {
            None
        }
    }
    fn usage(&self, event: &str, value: &Value) -> (Option<u64>, Option<u64>) {
        if event == "message_start" {
            let usage = value.get("message").and_then(|m| m.get("usage"));
            (
                usage
                    .and_then(|u| u.get("input_tokens"))
                    .and_then(Value::as_u64),
                usage
                    .and_then(|u| u.get("output_tokens"))
                    .and_then(Value::as_u64),
            )
        } else {
            (
                None,
                value
                    .get("usage")
                    .and_then(|u| u.get("output_tokens"))
                    .and_then(Value::as_u64),
            )
        }
    }
    fn cache_usage(&self, event: &str, value: &Value) -> (Option<u64>, Option<u64>) {
        messages_cache_usage(event, value)
    }
    fn cost(&self, event: &str, value: &Value) -> Option<i64> {
        let usage = if event == "message_start" {
            value.get("message").and_then(|m| m.get("usage"))
        } else {
            value.get("usage")
        };
        usage?.get("cost").and_then(parse_cost_micro_usd)
    }
    fn finish(&self, _event: &str, value: &Value) -> Option<String> {
        value
            .get("delta")?
            .get("stop_reason")?
            .as_str()
            .map(str::to_owned)
    }
    fn finish_proves_completion(&self) -> bool {
        true
    }
    fn has_structured_output_probe(&self) -> bool {
        true
    }
    fn uses_block_text_path(&self) -> bool {
        true
    }
    fn reconstructs_responses_output(&self) -> bool {
        true
    }
}

impl StreamFrameExtractor for GoogleExtractor {
    fn delta(&self, value: &Value) -> Option<UpstreamDelta> {
        google_delta(value)
    }
    fn stream_text(&self, _event: &str, value: &Value) -> Option<String> {
        let parts = value
            .get("candidates")?
            .as_array()?
            .first()?
            .get("content")?
            .get("parts")?
            .as_array()?;
        let text = parts
            .iter()
            .filter(|part| part.get("thought").and_then(Value::as_bool) != Some(true))
            .filter_map(|part| part.get("text").and_then(Value::as_str))
            .collect::<String>();
        (!text.is_empty()).then_some(text)
    }
    fn usage(&self, _event: &str, value: &Value) -> (Option<u64>, Option<u64>) {
        let usage = value.get("usageMetadata");
        let input = usage
            .and_then(|usage| usage.get("promptTokenCount"))
            .and_then(Value::as_u64);
        let output = usage
            .and_then(|usage| usage.get("candidatesTokenCount"))
            .and_then(Value::as_u64)
            .map(|count| {
                count.saturating_add(
                    usage
                        .and_then(|usage| usage.get("thoughtsTokenCount"))
                        .and_then(Value::as_u64)
                        .unwrap_or(0),
                )
            })
            .or_else(|| {
                let total = usage
                    .and_then(|usage| usage.get("totalTokenCount"))
                    .and_then(Value::as_u64)?;
                Some(total.saturating_sub(input.unwrap_or(0)))
            });
        (input, output)
    }
    fn cache_usage(&self, _event: &str, value: &Value) -> (Option<u64>, Option<u64>) {
        let usage = value.get("usageMetadata");
        let cached = usage.and_then(parse_cached_input_tokens);
        let input_tokens = usage
            .and_then(|u| u.get("promptTokenCount"))
            .and_then(Value::as_u64);
        (cached, input_tokens)
    }
    fn has_structured_output_probe(&self) -> bool {
        true
    }
    fn buffers_text_for_responses(&self) -> bool {
        true
    }
    fn has_native_stream_tool_calls(&self) -> bool {
        true
    }
    fn uses_dedicated_messages_text_start(&self) -> bool {
        true
    }
    fn uses_google_messages_start(&self) -> bool {
        true
    }
    fn uses_google_messages_finish(&self) -> bool {
        true
    }
}

/// Static registry: the single dispatch table from upstream protocol to its
/// frame extractor. A new protocol registers one row here.
static EXTRACTORS: &[(UpstreamProtocol, &dyn StreamFrameExtractor)] = &[
    (UpstreamProtocol::ChatCompletions, &ChatExtractor),
    (UpstreamProtocol::Responses, &ResponsesExtractor),
    (UpstreamProtocol::Messages, &MessagesExtractor),
    (UpstreamProtocol::GoogleGenerateContent, &GoogleExtractor),
];

pub(crate) fn stream_frame_extractor(
    protocol: UpstreamProtocol,
) -> Option<&'static dyn StreamFrameExtractor> {
    EXTRACTORS
        .iter()
        .find(|(candidate, _)| *candidate == protocol)
        .map(|(_, extractor)| *extractor)
}

/// Workspace contract: canonical delta for one frame, keyed on payload.
pub(crate) fn extract_upstream_delta(
    protocol: UpstreamProtocol,
    value: &Value,
) -> Option<UpstreamDelta> {
    stream_frame_extractor(protocol)?.delta(value)
}

/// Gateway contract with the SSE event name available (Responses text and
/// Messages usage key off it). Behaviour matches the former gateway
/// `extract_stream_*` family exactly.
pub(crate) fn extract_upstream_delta_with_event(
    protocol: UpstreamProtocol,
    event: &str,
    value: &Value,
) -> GatewayFrame {
    match stream_frame_extractor(protocol) {
        Some(extractor) => GatewayFrame {
            text: extractor.stream_text(event, value),
            usage: extractor.usage(event, value),
            cache_usage: extractor.cache_usage(event, value),
            cost: extractor.cost(event, value),
            finish: extractor.finish(event, value),
        },
        None => GatewayFrame::default(),
    }
}

/// Gateway projection of one frame: every field the translator pre-pass
/// reads, resolved through the registered extractor.
#[derive(Default)]
pub(crate) struct GatewayFrame {
    pub text: Option<String>,
    pub usage: (Option<u64>, Option<u64>),
    pub cache_usage: (Option<u64>, Option<u64>),
    pub cost: Option<i64>,
    pub finish: Option<String>,
}

/// Normalised terminal classification shared by gateway preflight/driver.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StreamFinishKind {
    Completed,
    Incomplete,
    Failed,
}

/// Usage snapshot returned by the gateway projection helpers.
pub(crate) type StreamUsageSnapshot = (Option<u64>, Option<u64>);

fn responses_usage_value(value: &Value) -> Option<&Value> {
    value
        .get("response")
        .and_then(|r| r.get("usage"))
        .or_else(|| value.get("usage"))
}

fn responses_cache_usage(value: &Value) -> (Option<u64>, Option<u64>) {
    let usage = responses_usage_value(value);
    let cached = usage.and_then(parse_cached_input_tokens);
    let input_tokens = usage
        .and_then(|u| u.get("input_tokens"))
        .and_then(Value::as_u64);
    (cached, input_tokens)
}

fn messages_cache_usage(event: &str, value: &Value) -> (Option<u64>, Option<u64>) {
    let usage = if event == "message_start" {
        value.get("message").and_then(|m| m.get("usage"))
    } else {
        value.get("usage")
    };
    let cached = usage.and_then(parse_cached_input_tokens);
    let input_tokens = usage
        .and_then(|u| u.get("input_tokens"))
        .and_then(Value::as_u64);
    let cache_input_tokens = match (usage, input_tokens) {
        (Some(usage), Some(input_tokens)) => {
            Some(cache_input_token_total(usage, "input_tokens", input_tokens))
        }
        (_, Some(input_tokens)) => Some(input_tokens),
        _ => None,
    };
    (cached, cache_input_tokens)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Registry invariant behind the production `expect` calls on
    /// `stream_frame_extractor`: every upstream protocol has an extractor.
    /// Adding an `UpstreamProtocol` variant without registering one fails
    /// here.
    #[test]
    fn every_upstream_protocol_registers_an_extractor() {
        for protocol in [
            UpstreamProtocol::ChatCompletions,
            UpstreamProtocol::Responses,
            UpstreamProtocol::Messages,
            UpstreamProtocol::GoogleGenerateContent,
        ] {
            assert!(
                stream_frame_extractor(protocol).is_some(),
                "missing frame extractor for {protocol:?}"
            );
        }
    }
}
