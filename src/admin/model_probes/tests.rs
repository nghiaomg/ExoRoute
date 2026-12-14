use super::*;

#[test]
fn model_probes_are_non_streaming_and_use_protocol_specific_paths() {
    for (protocol, path) in [
        (Protocol::ChatCompletions, "/v1/chat/completions"),
        (Protocol::Responses, "/v1/responses"),
        (Protocol::Messages, "/v1/messages"),
    ] {
        let body = model_probe_body("sample-model", protocol);
        assert_eq!(body["model"], "sample-model");
        assert_eq!(body["stream"], false);
        assert_eq!(
            model_test_endpoint_url("https://api.example.com/v1", protocol)
                .expect("valid model test URL")
                .path(),
            path,
        );
    }
    assert_eq!(
        model_probe_body("sample-model", Protocol::Responses)["max_output_tokens"],
        1
    );
    let responses_body = model_probe_body("sample-model", Protocol::Responses);
    assert!(responses_body["input"].is_array());
    assert_eq!(
        responses_body["input"][0]["content"][0],
        json!({"type":"input_text","text":"Reply with OK."})
    );
}

#[test]
fn model_tests_accept_provider_only_google_protocols() {
    assert_eq!(
        parse_model_test_protocol("google_generate_content").expect("Google protocol"),
        UpstreamProtocol::GoogleGenerateContent
    );
    assert!(
        parse_model_test_protocol("unsupported_protocol").is_err(),
        "unknown protocols must still be rejected"
    );
}

#[test]
fn model_probes_use_the_adapter_per_model_protocol_before_the_provider_default() {
    use UpstreamProtocol::{ChatCompletions, Messages, Responses};
    // OpenCode Go serves minimax-m3 only on /messages and muse-spark on
    // /responses even though the provider's preferred protocol is
    // chat_completions; probing with the preferred protocol made the
    // upstream reject the probe with HTTP 400 ModelProtocolUnsupported.
    assert_eq!(
        probe_protocol(
            crate::provider_adapters::OPENCODE_GO_ADAPTER_ID,
            "minimax-m3",
            ChatCompletions
        ),
        Messages
    );
    assert_eq!(
        probe_protocol(
            crate::provider_adapters::OPENCODE_GO_ADAPTER_ID,
            "muse-spark-1.3-contributor",
            ChatCompletions
        ),
        Responses
    );
    // A model the adapter mapping does not know, or an adapter without a
    // per-model mapping, keeps probing on the provider's preferred
    // protocol.
    assert_eq!(
        probe_protocol(
            crate::provider_adapters::OPENCODE_GO_ADAPTER_ID,
            "brand-new-model",
            ChatCompletions
        ),
        ChatCompletions
    );
    assert_eq!(
        probe_protocol(
            crate::provider_adapters::OPENROUTER_ADAPTER_ID,
            "anthropic/claude-test",
            Responses
        ),
        Responses
    );
}
