use super::*;

fn details() -> Value {
    json!([
        {"type":"reasoning.text","text":"plan","signature":"sig","id":"r1","format":"anthropic-claude-v1","index":0},
        {"type":"reasoning.encrypted","data":"opaque","id":"r2","format":"openai-responses-v1","index":1}
    ])
}

fn history() -> Value {
    json!({"model":"m","messages":[
        {"role":"user","content":"hi"},
        {"role":"assistant","content":"answer","reasoning_details":details()},
        {"role":"user","content":"again"}
    ]})
}

#[test]
fn assistant_history_replays_reasoning_details_verbatim() {
    let request = decode_request(Protocol::ChatCompletions, &history()).expect("history decodes");
    let mut body = encode_upstream_request(UpstreamProtocol::ChatCompletions, &request, "m")
        .expect("history encodes");
    assert_eq!(body["messages"][1]["reasoning_details"], details());
    assert_eq!(body["messages"][1]["content"], json!("answer"));

    crate::protocol::strip_reasoning_details(&mut body);
    assert!(body["messages"][1].get("reasoning_details").is_none());

    for protocol in [UpstreamProtocol::Messages, UpstreamProtocol::Responses] {
        let other = encode_upstream_request(protocol, &request, "m").expect("history encodes");
        assert!(!other.to_string().contains("opaque"), "{other}");
    }
}

#[test]
fn response_reasoning_and_details_reach_a_chat_client() {
    let upstream = json!({"id":"x","model":"m","choices":[{"finish_reason":"stop","message":{
        "role":"assistant","content":"answer","reasoning":"plan","reasoning_details":details()
    }}]});
    let response = decode_upstream_response(UpstreamProtocol::ChatCompletions, &upstream, "m")
        .expect("response decodes");
    let message = &encode_response(Protocol::ChatCompletions, &response)["choices"][0]["message"];
    assert_eq!(message["reasoning_details"], details());
    assert_eq!(message["reasoning_content"], json!("plan"));
}

#[test]
fn reasoning_details_that_are_not_objects_are_rejected() {
    let body = json!({"model":"m","messages":[
        {"role":"assistant","content":"a","reasoning_details":"text"}
    ]});
    let error = decode_request(Protocol::ChatCompletions, &body).expect_err("invalid shape");
    assert!(error.contains("reasoning_details"), "{error}");
}
