use super::*;
use crate::protocol::UpstreamProtocol;
use serde_json::json;

#[test]
fn chat_completions_frames_yield_text_then_terminal_with_usage() {
    let delta = extract_upstream_delta(
        UpstreamProtocol::ChatCompletions,
        &json!({"choices":[{"delta":{"content":"Hel"}}]}),
    );
    assert!(matches!(delta, Some(UpstreamDelta::Text(text)) if text == "Hel"));

    // Empty content fragments produce nothing.
    let empty = extract_upstream_delta(
        UpstreamProtocol::ChatCompletions,
        &json!({"choices":[{"delta":{"content":""}}]}),
    );
    assert!(empty.is_none());

    let terminal = extract_upstream_delta(
        UpstreamProtocol::ChatCompletions,
        &json!({
            "model": "sample-model",
            "choices":[{"delta":{},"finish_reason":"stop"}],
            "usage":{"prompt_tokens":3,"completion_tokens":5}
        }),
    );
    let Some(UpstreamDelta::Terminal {
        model,
        finish_reason,
        input_tokens,
        output_tokens,
    }) = terminal
    else {
        panic!("finish_reason frame must be terminal");
    };
    assert_eq!(model, "sample-model");
    assert_eq!(finish_reason, "stop");
    assert_eq!(input_tokens, Some(3));
    assert_eq!(output_tokens, Some(5));

    let length = extract_upstream_delta(
        UpstreamProtocol::ChatCompletions,
        &json!({"choices":[{"delta":{},"finish_reason":"length"}]}),
    );
    assert!(matches!(
        length,
        Some(UpstreamDelta::Terminal { finish_reason, .. }) if finish_reason == "length"
    ));
}

#[test]
fn messages_frames_yield_text_reasoning_usage_and_terminal() {
    let text = extract_upstream_delta(
        UpstreamProtocol::Messages,
        &json!({"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}),
    );
    assert!(matches!(text, Some(UpstreamDelta::Text(t)) if t == "Hi"));

    let thinking = extract_upstream_delta(
        UpstreamProtocol::Messages,
        &json!({"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hmm"}}),
    );
    assert!(matches!(thinking, Some(UpstreamDelta::Reasoning(t)) if t == "hmm"));

    let start = extract_upstream_delta(
        UpstreamProtocol::Messages,
        &json!({"type":"message_start","message":{"model":"claude-x","usage":{"input_tokens":11}}}),
    );
    let Some(UpstreamDelta::Usage {
        model,
        input_tokens,
        ..
    }) = start
    else {
        panic!("message_start must carry a usage snapshot");
    };
    assert_eq!(model, "claude-x");
    assert_eq!(input_tokens, Some(11));

    let terminal = extract_upstream_delta(
        UpstreamProtocol::Messages,
        &json!({"type":"message_delta","delta":{"stop_reason":"max_tokens"},"usage":{"output_tokens":7}}),
    );
    assert!(matches!(
        terminal,
        Some(UpstreamDelta::Terminal { finish_reason, output_tokens: Some(7), .. })
            if finish_reason == "length"
    ));
}

#[test]
fn responses_frames_yield_text_reasoning_and_completed_terminal() {
    let text = extract_upstream_delta(
        UpstreamProtocol::Responses,
        &json!({"type":"response.output_text.delta","delta":"hi"}),
    );
    assert!(matches!(text, Some(UpstreamDelta::Text(t)) if t == "hi"));

    let reasoning = extract_upstream_delta(
        UpstreamProtocol::Responses,
        &json!({"type":"response.reasoning_summary_text.delta","delta":"because"}),
    );
    assert!(matches!(reasoning, Some(UpstreamDelta::Reasoning(t)) if t == "because"));

    let terminal = extract_upstream_delta(
        UpstreamProtocol::Responses,
        &json!({
            "type":"response.completed",
            "response":{
                "model":"gpt-x",
                "status":"completed",
                "usage":{"input_tokens":4,"output_tokens":9}
            }
        }),
    );
    assert!(matches!(
        terminal,
        Some(UpstreamDelta::Terminal { model, finish_reason, input_tokens: Some(4), output_tokens: Some(9) })
            if model == "gpt-x" && finish_reason == "stop"
    ));

    let incomplete = extract_upstream_delta(
        UpstreamProtocol::Responses,
        &json!({"type":"response.incomplete","response":{"usage":{"output_tokens":2}}}),
    );
    assert!(matches!(
        incomplete,
        Some(UpstreamDelta::Terminal { finish_reason, .. }) if finish_reason == "length"
    ));
}

#[test]
fn google_frames_yield_text_and_terminal() {
    let text = extract_upstream_delta(
        UpstreamProtocol::GoogleGenerateContent,
        &json!({"candidates":[{"content":{"parts":[{"text":"xin chao"}]}}]}),
    );
    assert!(matches!(text, Some(UpstreamDelta::Text(t)) if t == "xin chao"));

    let terminal = extract_upstream_delta(
        UpstreamProtocol::GoogleGenerateContent,
        &json!({
            "modelVersion":"gemini-x",
            "candidates":[{"finishReason":"STOP"}],
            "usageMetadata":{"promptTokenCount":6,"candidatesTokenCount":8}
        }),
    );
    assert!(matches!(
        terminal,
        Some(UpstreamDelta::Terminal { model, finish_reason, input_tokens: Some(6), output_tokens: Some(8) })
            if model == "gemini-x" && finish_reason == "stop"
    ));
}

#[test]
fn unknown_frames_and_errors_are_tolerated() {
    assert!(
        extract_upstream_delta(
            UpstreamProtocol::ChatCompletions,
            &json!({"choices":[{"delta":{"role":"assistant"}}]}),
        )
        .is_none()
    );
    assert!(extract_upstream_delta(UpstreamProtocol::Messages, &json!({"type":"ping"}),).is_none());
    assert!(
        extract_upstream_delta(
            UpstreamProtocol::Responses,
            &json!({"type":"response.output_item.added","item":{}}),
        )
        .is_none()
    );
}
