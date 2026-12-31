use super::*;

fn request(messages: Vec<Message>) -> CanonicalRequest {
    CanonicalRequest {
        source_protocol: Protocol::ChatCompletions,
        model: "opencode-model".to_owned(),
        messages,
        tools: Vec::new(),
        tool_choice: None,
        temperature: None,
        top_p: None,
        max_tokens: None,
        stop: Vec::new(),
        stream: false,
        metadata: BTreeMap::new(),
        output_styles_applied: false,
    }
}

fn message(role: Role, content: Vec<ContentBlock>) -> Message {
    Message {
        role,
        content,
        name: None,
    }
}

#[test]
fn encodes_roles_generation_options_and_tool_declarations() {
    let mut request = request(vec![
        message(
            Role::System,
            vec![ContentBlock::Text {
                text: "Be concise".to_owned(),
            }],
        ),
        message(
            Role::User,
            vec![ContentBlock::Text {
                text: "Add these".to_owned(),
            }],
        ),
        message(
            Role::Assistant,
            vec![ContentBlock::ToolCall {
                id: "call-1".to_owned(),
                name: "sum".to_owned(),
                arguments: json!({"a":2,"b":3}),
            }],
        ),
        message(
            Role::Tool,
            vec![ContentBlock::ToolResult {
                tool_call_id: "call-1".to_owned(),
                content: vec![ContentBlock::Text {
                    text: "5".to_owned(),
                }],
            }],
        ),
    ]);
    request.tools.push(Tool {
        name: "sum".to_owned(),
        description: Some("Add two numbers".to_owned()),
        parameters: json!({"type":"object","properties":{"a":{"type":"number"}}}),
    });
    request.tool_choice = Some(json!({"type":"function","function":{"name":"sum"}}));
    request.temperature = Some(0.3);
    request.top_p = Some(0.8);
    request.max_tokens = Some(128);
    request.stop = vec!["END".to_owned()];
    request.stream = true;

    let encoded = encode_request(&request, "google-model").expect("request should encode");
    assert_eq!(
        encoded["systemInstruction"]["parts"][0]["text"],
        "Be concise"
    );
    assert_eq!(encoded["contents"][0]["role"], "user");
    assert_eq!(
        encoded["contents"][1]["parts"][0]["functionCall"]["id"],
        "call-1"
    );
    assert_eq!(encoded["contents"][2]["role"], "user");
    assert_eq!(
        encoded["contents"][2]["parts"][0]["functionResponse"]["name"],
        "sum"
    );
    assert_eq!(
        encoded["tools"][0]["functionDeclarations"][0]["name"],
        "sum"
    );
    assert_eq!(
        encoded["toolConfig"]["functionCallingConfig"]["mode"],
        "ANY"
    );
    assert_eq!(
        encoded["toolConfig"]["functionCallingConfig"]["allowedFunctionNames"][0],
        "sum"
    );
    assert!(
        encoded["generationConfig"]["temperature"]
            .as_f64()
            .is_some_and(|value| (value - 0.3).abs() < 1e-6)
    );
    assert!(
        encoded["generationConfig"]["topP"]
            .as_f64()
            .is_some_and(|value| (value - 0.8).abs() < 1e-6)
    );
    assert_eq!(encoded["generationConfig"]["maxOutputTokens"], 128);
    assert_eq!(encoded["generationConfig"]["stopSequences"][0], "END");
    assert!(encoded.get("stream").is_none());
}

#[test]
fn encodes_inline_image_and_pdf_but_not_remote_media() {
    let media_request = request(vec![message(
        Role::User,
        vec![
            ContentBlock::Image {
                url: "data:image/png;base64,aGVsbG8=".to_owned(),
                detail: Some("high".to_owned()),
            },
            ContentBlock::Document {
                source: DocumentSource::Base64 {
                    media_type: "application/pdf".to_owned(),
                    data: "JVBERi0=".to_owned(),
                },
                filename: Some("document.pdf".to_owned()),
            },
        ],
    )]);
    let encoded = encode_request(&media_request, "google-model").expect("media should encode");
    assert_eq!(
        encoded["contents"][0]["parts"][0]["inlineData"]["mimeType"],
        "image/png"
    );
    assert_eq!(
        encoded["contents"][0]["parts"][1]["inlineData"]["mimeType"],
        "application/pdf"
    );

    let remote_image = request(vec![message(
        Role::User,
        vec![ContentBlock::Image {
            url: "https://example.com/image.png".to_owned(),
            detail: None,
        }],
    )]);
    assert!(encode_request(&remote_image, "m").is_err());

    let remote_document = request(vec![message(
        Role::User,
        vec![ContentBlock::Document {
            source: DocumentSource::Url {
                url: "https://example.com/file.pdf".to_owned(),
            },
            filename: None,
        }],
    )]);
    assert!(encode_request(&remote_document, "m").is_err());
}

#[test]
fn decodes_text_tools_finish_reason_and_usage() {
    let response = json!({
        "responseId":"resp-1",
        "modelVersion":"gemini-test",
        "candidates":[{
            "content":{"parts":[
                {"text":"hello"},
                {"functionCall":{"id":"call-9","name":"lookup","args":{"q":"x"}}}
            ]},
            "finishReason":"STOP"
        }],
        "usageMetadata":{"promptTokenCount":7,"cachedContentTokenCount":3,"candidatesTokenCount":4,"thoughtsTokenCount":2,"totalTokenCount":13}
    });
    let decoded = decode_response(&response, "requested").expect("response should decode");
    assert_eq!(decoded.id, "resp-1");
    assert_eq!(decoded.model, "gemini-test");
    assert_eq!(decoded.finish_reason, "tool_calls");
    assert_eq!(
        decoded.usage.as_ref().map(|usage| usage.input_tokens),
        Some(7)
    );
    assert_eq!(
        decoded.usage.as_ref().map(|usage| usage.output_tokens),
        Some(6)
    );
    assert_eq!(
        decoded.usage.as_ref().map(|usage| usage.cached_tokens),
        Some(3)
    );
    assert!(matches!(
        decoded.message.content.get(1),
        Some(ContentBlock::ToolCall { id, name, arguments })
            if id == "call-9" && name == "lookup" && arguments["q"] == "x"
    ));
}

#[test]
fn decodes_image_document_and_finish_reasons() {
    let response = json!({
        "candidates":[{
            "content":{"parts":[
                {"inlineData":{"mimeType":"image/png","data":"aGVsbG8="}},
                {"inlineData":{"mimeType":"application/pdf","data":"JVBERi0="}}
            ]},
            "finishReason":"MAX_TOKENS"
        }],
        "usageMetadata":{"promptTokenCount":3,"totalTokenCount":9}
    });
    let decoded = decode_response(&response, "requested").expect("response should decode");
    assert_eq!(decoded.finish_reason, "length");
    assert_eq!(
        decoded.usage.as_ref().map(|usage| usage.output_tokens),
        Some(6)
    );
    assert!(matches!(
        &decoded.message.content[0],
        ContentBlock::GeneratedImage { .. }
    ));
    assert!(matches!(
        &decoded.message.content[1],
        ContentBlock::Document { .. }
    ));

    let blocked = json!({"candidates":[{"content":{"parts":[]},"finishReason":"SAFETY"}]});
    assert_eq!(
        decode_response(&blocked, "m")
            .expect("safety response")
            .finish_reason,
        "content_filter"
    );
}

#[test]
fn rejects_unrepresentable_metadata_media_and_tool_results() {
    let mut with_metadata = request(vec![message(
        Role::User,
        vec![ContentBlock::Text {
            text: "hi".to_owned(),
        }],
    )]);
    with_metadata
        .metadata
        .insert("unknown_unsupported_field".to_owned(), json!("value"));
    assert!(encode_request(&with_metadata, "m").is_err());

    let bad_pdf = request(vec![message(
        Role::User,
        vec![ContentBlock::Document {
            source: DocumentSource::Base64 {
                media_type: "application/msword".to_owned(),
                data: "YQ==".to_owned(),
            },
            filename: None,
        }],
    )]);
    assert!(encode_request(&bad_pdf, "m").is_err());

    let invalid_base64 = request(vec![message(
        Role::User,
        vec![ContentBlock::Image {
            url: "data:image/png;base64,aGVs!G8=".to_owned(),
            detail: None,
        }],
    )]);
    assert!(encode_request(&invalid_base64, "m").is_err());

    let unknown_tool_result = request(vec![message(
        Role::Tool,
        vec![ContentBlock::ToolResult {
            tool_call_id: "missing".to_owned(),
            content: vec![ContentBlock::Text {
                text: "done".to_owned(),
            }],
        }],
    )]);
    assert!(encode_request(&unknown_tool_result, "m").is_err());
}

#[test]
fn rejects_unsupported_response_parts_and_multiple_candidates() {
    let remote = json!({"candidates":[{"content":{"parts":[{"fileData":{"fileUri":"https://example.com/a.png","mimeType":"image/png"}}]},"finishReason":"STOP"}]});
    assert!(decode_response(&remote, "m").is_err());

    let multiple = json!({"candidates":[
        {"content":{"parts":[{"text":"one"}]},"finishReason":"STOP"},
        {"content":{"parts":[{"text":"two"}]},"finishReason":"STOP"}
    ]});
    assert!(decode_response(&multiple, "m").is_err());

    let malformed_call = json!({"candidates":[{"content":{"parts":[{"functionCall":{"name":"lookup","args":[]}}]},"finishReason":"STOP"}]});
    assert!(decode_response(&malformed_call, "m").is_err());
}

#[test]
fn translates_supported_google_metadata() {
    let mut req = request(vec![message(
        Role::User,
        vec![ContentBlock::Text {
            text: "hi".to_owned(),
        }],
    )]);
    req.metadata
        .insert("stream_options".to_owned(), json!({"include_usage": true}));
    req.metadata.insert("user".to_owned(), json!("test-user"));
    req.metadata.insert("seed".to_owned(), json!(12345));
    req.metadata
        .insert("response_format".to_owned(), json!({"type": "json_object"}));
    req.metadata
        .insert("frequency_penalty".to_owned(), json!(0.5));
    req.metadata
        .insert("presence_penalty".to_owned(), json!(-0.5));
    req.metadata
        .insert("reasoning_effort".to_owned(), json!("high"));

    let encoded = encode_request(&req, "gemini-2.5-flash").expect("should encode");
    let gen_config = encoded
        .get("generationConfig")
        .expect("generationConfig should be present");
    assert_eq!(
        gen_config.get("responseMimeType"),
        Some(&json!("application/json"))
    );
    assert_eq!(gen_config.get("frequencyPenalty"), Some(&json!(0.5)));
    assert_eq!(gen_config.get("presencePenalty"), Some(&json!(-0.5)));
    assert_eq!(
        gen_config
            .get("thinkingConfig")
            .and_then(|tc| tc.get("thinkingLevel")),
        Some(&json!("high"))
    );
}

#[test]
fn translates_reasoning_and_thinking_metadata_options() {
    // 1. String effort in "reasoning"
    let mut req1 = request(vec![message(
        Role::User,
        vec![ContentBlock::Text {
            text: "hi".to_owned(),
        }],
    )]);
    req1.metadata
        .insert("reasoning".to_owned(), json!("medium"));
    let enc1 = encode_request(&req1, "gemini-2.5-flash").expect("enc1");
    assert_eq!(
        enc1["generationConfig"]["thinkingConfig"]["thinkingLevel"],
        json!("medium")
    );

    // 2. Object with effort in "reasoning"
    let mut req2 = request(vec![message(
        Role::User,
        vec![ContentBlock::Text {
            text: "hi".to_owned(),
        }],
    )]);
    req2.metadata.insert(
        "reasoning".to_owned(),
        json!({"effort": "high", "summary": "auto"}),
    );
    let enc2 = encode_request(&req2, "gemini-2.5-flash").expect("enc2");
    assert_eq!(
        enc2["generationConfig"]["thinkingConfig"]["thinkingLevel"],
        json!("high")
    );

    // 3. Object with budget_tokens in "reasoning"
    let mut req3 = request(vec![message(
        Role::User,
        vec![ContentBlock::Text {
            text: "hi".to_owned(),
        }],
    )]);
    req3.metadata
        .insert("reasoning".to_owned(), json!({"budget_tokens": 4096}));
    let enc3 = encode_request(&req3, "gemini-2.5-flash").expect("enc3");
    assert_eq!(
        enc3["generationConfig"]["thinkingConfig"]["thinkingBudget"],
        json!(4096)
    );

    // 4. Disabled effort in "reasoning"
    let mut req4 = request(vec![message(
        Role::User,
        vec![ContentBlock::Text {
            text: "hi".to_owned(),
        }],
    )]);
    req4.metadata
        .insert("reasoning".to_owned(), json!({"effort": "none"}));
    let enc4 = encode_request(&req4, "gemini-2.5-flash").expect("enc4");
    assert_eq!(
        enc4["generationConfig"]["thinkingConfig"]["thinkingBudget"],
        json!(0)
    );

    // 5. Native thinking_level and thinking_budget options
    let mut req5 = request(vec![message(
        Role::User,
        vec![ContentBlock::Text {
            text: "hi".to_owned(),
        }],
    )]);
    req5.metadata
        .insert("thinking_level".to_owned(), json!("low"));
    req5.metadata
        .insert("thinking_budget".to_owned(), json!(1024));
    let enc5 = encode_request(&req5, "gemini-2.5-flash").expect("enc5");
    assert_eq!(
        enc5["generationConfig"]["thinkingConfig"]["thinkingLevel"],
        json!("low")
    );
    assert_eq!(
        enc5["generationConfig"]["thinkingConfig"]["thinkingBudget"],
        json!(1024)
    );
}

#[test]
fn translates_json_schema_response_format() {
    let mut req = request(vec![message(
        Role::User,
        vec![ContentBlock::Text {
            text: "hi".to_owned(),
        }],
    )]);
    req.metadata.insert(
        "response_format".to_owned(),
        json!({
            "type": "json_schema",
            "json_schema": {
                "name": "result",
                "schema": {
                    "type": "object",
                    "properties": {"name": {"type": "string"}},
                    "required": ["name"]
                }
            }
        }),
    );
    let encoded = encode_request(&req, "gemini-2.5-flash").expect("should encode");
    let gen_config = encoded
        .get("generationConfig")
        .expect("generationConfig should be present");
    assert_eq!(
        gen_config.get("responseMimeType"),
        Some(&json!("application/json"))
    );
    assert!(gen_config.get("responseSchema").is_some());
}

fn client_request(body: Value) -> Result<CanonicalRequest, String> {
    decode_google_request(&body)
}

#[test]
fn gemini_client_request_decodes_turns_system_and_generation_config() {
    let request = client_request(json!({
        "model": "gemini-2.5-flash",
        "stream": true,
        "systemInstruction": {"parts": [{"text": "be brief"}]},
        "contents": [
            {"role": "user", "parts": [{"text": "hi"}]},
            {"role": "model", "parts": [{"text": "hello"}]}
        ],
        "generationConfig": {
            "temperature": 0.5,
            "topP": 0.9,
            "maxOutputTokens": 64,
            "stopSequences": ["END"],
            "candidateCount": 1
        },
        "safetySettings": [{"category": "HARM_CATEGORY_DANGEROUS_CONTENT", "threshold": "BLOCK_NONE"}]
    }))
    .expect("valid Gemini request");
    assert_eq!(request.source_protocol, Protocol::GoogleGenerateContent);
    assert_eq!(request.model, "gemini-2.5-flash");
    assert!(request.stream);
    assert_eq!(request.messages.len(), 3);
    assert!(matches!(request.messages[0].role, Role::System));
    assert!(matches!(request.messages[1].role, Role::User));
    assert!(matches!(request.messages[2].role, Role::Assistant));
    assert_eq!(request.temperature, Some(0.5));
    assert_eq!(request.top_p, Some(0.9));
    assert_eq!(request.max_tokens, Some(64));
    assert_eq!(request.stop, vec!["END".to_owned()]);
    assert!(request.metadata.contains_key("safetySettings"));
    assert!(!request.metadata.contains_key("model"));
    assert!(!request.metadata.contains_key("stream"));
}

#[test]
fn gemini_function_calls_pair_responses_by_name_and_map_tool_choice() {
    let request = client_request(json!({
        "model": "m",
        "contents": [
            {"role": "user", "parts": [{"text": "weather?"}]},
            {"role": "model", "parts": [{"functionCall": {"name": "get_weather", "args": {"city": "Hanoi"}}}]},
            {"role": "user", "parts": [{"functionResponse": {"name": "get_weather", "response": {"temp": 30}}}]}
        ],
        "tools": [{"functionDeclarations": [{
            "name": "get_weather",
            "description": "weather lookup",
            "parameters": {"type": "OBJECT", "properties": {"city": {"type": "STRING"}}}
        }]}],
        "toolConfig": {"functionCallingConfig": {"mode": "ANY", "allowedFunctionNames": ["get_weather"]}}
    }))
    .expect("valid Gemini tool request");
    let ContentBlock::ToolCall {
        id: call_id,
        name,
        arguments,
    } = &request.messages[1].content[0]
    else {
        panic!("functionCall must decode to a tool call");
    };
    assert_eq!(call_id, "gemini_call_1");
    assert_eq!(name, "get_weather");
    assert_eq!(arguments["city"], "Hanoi");
    let ContentBlock::ToolResult {
        tool_call_id,
        content,
    } = &request.messages[2].content[0]
    else {
        panic!("functionResponse must decode to a tool result");
    };
    assert_eq!(tool_call_id, "gemini_call_1");
    assert!(matches!(&content[0], ContentBlock::Text { text } if text.contains("\"temp\":30")));
    assert_eq!(request.tools[0].parameters["type"], "object");
    assert_eq!(
        request.tools[0].parameters["properties"]["city"]["type"],
        "string"
    );
    assert_eq!(
        request.tool_choice,
        Some(json!({"type": "function", "function": {"name": "get_weather"}}))
    );
}

#[test]
fn gemini_inline_data_and_file_data_map_to_image_and_document_blocks() {
    let request = client_request(json!({
        "model": "m",
        "contents": [{"role": "user", "parts": [
            {"inlineData": {"mimeType": "image/png", "data": "iVBORw0KGgo="}},
            {"inlineData": {"mimeType": "application/pdf", "data": "JVBERi0="}},
            {"fileData": {"mimeType": "application/pdf", "fileUri": "https://example.com/a.pdf"}}
        ]}]
    }))
    .expect("valid media request");
    let content = &request.messages[0].content;
    assert!(
        matches!(&content[0], ContentBlock::Image { url, .. } if url == "data:image/png;base64,iVBORw0KGgo=")
    );
    assert!(matches!(
        &content[1],
        ContentBlock::Document { source: DocumentSource::Base64 { media_type, .. }, .. }
            if media_type == "application/pdf"
    ));
    assert!(matches!(
        &content[2],
        ContentBlock::Document { source: DocumentSource::Url { url }, .. }
            if url == "https://example.com/a.pdf"
    ));
}

#[test]
fn gemini_rejects_content_it_cannot_represent() {
    let cases = [
        (
            json!([{"role": "user", "parts": [{"executableCode": {"language": "PYTHON", "code": "1"}}]}]),
            "unsupported Gemini content part field 'executableCode'",
        ),
        (
            json!([{"role": "user", "parts": [{"text": "a", "inlineData": {"mimeType": "image/png", "data": "AAAA"}}]}]),
            "exactly one payload",
        ),
        (
            json!([{"role": "user", "parts": [{"functionResponse": {"name": "lookup", "response": {}}}]}]),
            "has no preceding functionCall",
        ),
        (
            json!([
                {"role": "model", "parts": [{"functionCall": {"name": "lookup", "args": {}}}]},
                {"role": "user", "parts": [{"functionResponse": {"name": "other", "response": {}}}]}
            ]),
            "has no preceding functionCall",
        ),
        (
            json!([{"role": "user", "parts": [{"inlineData": {"mimeType": "image/png", "data": "not base64!"}}]}]),
            "must be base64",
        ),
        (
            json!([{"role": "user", "parts": [{"text": "hi", "thought": true}]}]),
            "only valid in model turns",
        ),
        (
            json!([{"role": "user", "parts": [{"text": "hi"}]}, {"role": "tool", "parts": []}]),
            "unsupported Gemini content role 'tool'",
        ),
    ];
    for (contents, expected) in cases {
        let error = client_request(json!({"model": "m", "contents": contents}))
            .expect_err("unrepresentable Gemini content must be rejected");
        assert!(
            error.contains(expected),
            "expected '{expected}' in '{error}'"
        );
    }
}

#[test]
fn gemini_rejects_unsupported_tools_and_generation_options() {
    let cases = [
        (
            json!({"tools": [{"googleSearch": {}}]}),
            "unsupported Gemini tool 'googleSearch'",
        ),
        (
            json!({"generationConfig": {"candidateCount": 2}}),
            "only candidateCount 1 is supported",
        ),
        (
            json!({"generationConfig": {"responseMimeType": "application/json"}}),
            "unsupported generationConfig field 'responseMimeType'",
        ),
        (
            json!({"toolConfig": {"functionCallingConfig": {"mode": "VALIDATED"}}}),
            "unsupported functionCallingConfig mode 'VALIDATED'",
        ),
        (
            json!({"toolConfig": {"functionCallingConfig": {"mode": "ANY", "allowedFunctionNames": ["a", "b"]}}}),
            "more than one allowedFunctionNames",
        ),
        (
            json!({"tools": [{"functionDeclarations": [{"name": "lookup", "response": {}}]}]}),
            "unsupported function declaration field 'response'",
        ),
    ];
    for (extra, expected) in cases {
        let mut body =
            json!({"model": "m", "contents": [{"role": "user", "parts": [{"text": "hi"}]}]});
        for (key, value) in extra.as_object().expect("extra fields are an object") {
            body[key.as_str()] = value.clone();
        }
        let error = client_request(body).expect_err("unsupported option must be rejected");
        assert!(
            error.contains(expected),
            "expected '{expected}' in '{error}'"
        );
    }
}

#[test]
fn gemini_response_encodes_parts_finish_reason_and_usage() {
    let response = CanonicalResponse {
        id: "resp-1".to_owned(),
        model: "gemini-2.5-flash".to_owned(),
        message: Message {
            role: Role::Assistant,
            content: vec![
                ContentBlock::Text {
                    text: "checking".to_owned(),
                },
                ContentBlock::ToolCall {
                    id: "call-1".to_owned(),
                    name: "get_weather".to_owned(),
                    arguments: json!({"city": "Hanoi"}),
                },
            ],
            name: None,
        },
        finish_reason: "tool_calls".to_owned(),
        usage: Some(Usage {
            input_tokens: 120,
            output_tokens: 7,
            cached_tokens: 100,
            cost_micro_usd: None,
            cache_input_tokens: 0,
        }),
    };
    let body = encode_google_response(&response);
    let candidate = &body["candidates"][0];
    assert_eq!(candidate["content"]["role"], "model");
    assert_eq!(candidate["content"]["parts"][0]["text"], "checking");
    assert_eq!(
        candidate["content"]["parts"][1]["functionCall"]["id"],
        "call-1"
    );
    assert_eq!(
        candidate["content"]["parts"][1]["functionCall"]["name"],
        "get_weather"
    );
    assert_eq!(
        candidate["content"]["parts"][1]["functionCall"]["args"]["city"],
        "Hanoi"
    );
    assert_eq!(candidate["finishReason"], "STOP");
    assert_eq!(body["modelVersion"], "gemini-2.5-flash");
    assert_eq!(body["responseId"], "resp-1");
    assert_eq!(body["usageMetadata"]["promptTokenCount"], 120);
    assert_eq!(body["usageMetadata"]["cachedContentTokenCount"], 100);
    assert_eq!(body["usageMetadata"]["candidatesTokenCount"], 7);
    assert_eq!(body["usageMetadata"]["totalTokenCount"], 127);
}

#[test]
fn gemini_finish_reasons_map_to_google_names() {
    assert_eq!(gemini_finish_reason("stop"), "STOP");
    assert_eq!(gemini_finish_reason("tool_calls"), "STOP");
    assert_eq!(gemini_finish_reason("length"), "MAX_TOKENS");
    assert_eq!(gemini_finish_reason("content_filter"), "SAFETY");
    assert_eq!(gemini_finish_reason("anything_else"), "OTHER");
}
