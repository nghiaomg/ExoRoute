//! Gateway stream-frame projections over the shared protocol extractors.
//!
//! All per-protocol frame reading lives behind
//! `crate::protocol::stream_extract`: this module only adapts the gateway
//! signatures (event name included) onto the registered
//! `StreamFrameExtractor` projection. Chat tool-call accumulation lives in
//! `tool_calls`.

use super::*;

use crate::protocol::extract_upstream_delta_with_event;

/// Text carried by one upstream frame, if any.
pub(crate) fn extract_stream_text(
    protocol: UpstreamProtocol,
    event: &str,
    value: &Value,
) -> Option<String> {
    extract_upstream_delta_with_event(protocol, event, value).text
}

pub(crate) fn extract_stream_finish(
    protocol: UpstreamProtocol,
    event: &str,
    value: &Value,
) -> Option<String> {
    // Responses terminal classification stays gateway-side: it needs the
    // terminal-state machine in `errors`. The extractor capability selects
    // that path without naming the protocol here.
    let extractor = crate::protocol::stream_frame_extractor(protocol)
        .expect("every upstream protocol registers an extractor");
    if extractor.observes_typed_events() {
        return responses_stream_finish(event, value);
    }
    extract_upstream_delta_with_event(protocol, event, value).finish
}

fn responses_stream_finish(event: &str, value: &Value) -> Option<String> {
    if !is_responses_terminal_event(event, value) {
        return None;
    }
    let response = value.get("response").unwrap_or(value);
    if responses_terminal_state(event, value) == Some(ResponsesTerminal::Incomplete)
        || response
            .get("incomplete_details")
            .and_then(|details| details.get("reason"))
            .and_then(Value::as_str)
            == Some("max_output_tokens")
    {
        Some("length".to_owned())
    } else if response
        .get("output")
        .and_then(Value::as_array)
        .is_some_and(|items| {
            items
                .iter()
                .any(|item| item.get("type").and_then(Value::as_str) == Some("function_call"))
        })
    {
        Some("tool_calls".to_owned())
    } else {
        Some("stop".to_owned())
    }
}

pub(crate) fn extract_stream_usage(
    protocol: UpstreamProtocol,
    event: &str,
    value: &Value,
) -> (Option<u64>, Option<u64>) {
    extract_upstream_delta_with_event(protocol, event, value).usage
}

pub(crate) fn extract_stream_cache_usage(
    protocol: UpstreamProtocol,
    event: &str,
    value: &Value,
) -> (Option<u64>, Option<u64>) {
    extract_upstream_delta_with_event(protocol, event, value).cache_usage
}

pub(crate) fn extract_stream_cost(
    protocol: UpstreamProtocol,
    event: &str,
    value: &Value,
) -> Option<i64> {
    extract_upstream_delta_with_event(protocol, event, value).cost
}
