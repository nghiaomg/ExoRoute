//! Responses request encoder.

use super::*;

pub(super) fn encode(request: &CanonicalRequest, model: &str) -> Result<Value, String> {
    if request.messages.iter().any(|m| {
        matches!(m.role, Role::System | Role::Developer) && m.content.iter().any(is_non_text_media)
    }) {
        return Err("Responses instructions cannot contain image or document blocks; place them in a user message".to_owned());
    }
    let mut input = Vec::new();
    for message in request
        .messages
        .iter()
        .filter(|m| !matches!(m.role, Role::System | Role::Developer))
    {
        let assistant_message = matches!(message.role, Role::Assistant);
        let mut content = Vec::new();
        for block in &message.content {
            match block {
                    ContentBlock::ToolCall { id, name, arguments } => input.push(json!({"type":"function_call","call_id":id,"name":name,"arguments":arguments.to_string()})),
                    ContentBlock::ToolResult { tool_call_id, content: result } => input.push(json!({"type":"function_call_output","call_id":tool_call_id,"output":result.iter().filter_map(|b| if let ContentBlock::Text{text}=b {Some(text.as_str())} else {None}).collect::<Vec<_>>().join("\n")})),
                    // Responses input reasoning items cannot carry text: the
                    // upstream rejects any content array on them ("expected
                    // maximum length 0"), and replayed reasoning only
                    // round-trips through encrypted_content, which the
                    // canonical request does not retain. Assistant reasoning
                    // text is therefore not forwarded; the assistant turn
                    // still replays through its text and tool-call items.
                    ContentBlock::Reasoning { .. } if assistant_message => {}
                    other => {
                        if let Some(value) =
                            content_to_responses_input(other, assistant_message)
                        {
                            content.push(value);
                        }
                    }
                }
        }
        if !content.is_empty() {
            let role = if matches!(message.role, Role::Tool) {
                "user"
            } else {
                message.role.as_str()
            };
            input.push(json!({"role":role,"content":content}));
        }
    }
    let instructions = request
        .messages
        .iter()
        .filter(|m| matches!(m.role, Role::System | Role::Developer))
        .flat_map(|m| m.content.iter())
        .filter_map(|b| {
            if let ContentBlock::Text { text } = b {
                Some(text.as_str())
            } else {
                None
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let mut result = json!({"model":model,"input":input,"stream":request.stream});
    if !instructions.is_empty() {
        result["instructions"] = json!(instructions);
    }
    if !request.tools.is_empty() {
        result["tools"] = json!(request.tools.iter().map(|tool| json!({"type":"function","name":tool.name,"description":tool.description,"parameters":tool.parameters})).collect::<Vec<_>>());
    }
    if let Some(choice) = &request.tool_choice {
        result["tool_choice"] = super::request_encoder(Protocol::Responses)
            .expect("registered in ENCODERS")
            .encode_tool_choice(choice)?;
    }
    // Responses-native options are already part of the upstream
    // contract. Forward them verbatim rather than treating them as
    // translation options, while still letting `apply_responses_metadata`
    // normalize the shared option aliases. Messages-sourced options are
    // kept out of that normalization so unrepresentable fields do not
    // turn a translation into an error; Chat keeps its strict option
    // validation.
    let metadata: BTreeMap<String, Value> = match request.source_protocol {
        Protocol::Responses => {
            let mut normalized = BTreeMap::new();
            let mut native = Vec::new();
            for (key, value) in &request.metadata {
                if RESPONSES_NORMALIZED_OPTIONS
                    .iter()
                    .any(|name| key.eq_ignore_ascii_case(name))
                {
                    normalized.insert(key.clone(), value.clone());
                } else if result.get(key).is_none() {
                    if unsafe_forwarding_option(key) {
                        return Err(format!("request option '{key}' cannot be forwarded safely"));
                    }
                    if key.eq_ignore_ascii_case("previous_response_id") {
                        validate_native_identifier(key, value)?;
                    }
                    native.push((key.clone(), value.clone()));
                }
            }
            for (key, value) in native {
                result[key] = value;
            }
            normalized
        }
        Protocol::Messages | Protocol::GoogleGenerateContent => request
            .metadata
            .iter()
            .filter(|(key, _)| {
                RESPONSES_NORMALIZED_OPTIONS
                    .iter()
                    .any(|name| key.eq_ignore_ascii_case(name))
            })
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect(),
        Protocol::ChatCompletions => request.metadata.clone(),
    };
    super::super::request_metadata::apply_responses_metadata(&metadata, &mut result, model)?;
    copy_options(request, &mut result, true);
    Ok(result)
}

pub(crate) fn content_to_responses_input(
    block: &ContentBlock,
    assistant_message: bool,
) -> Option<Value> {
    match block {
        ContentBlock::Text { text } => Some(json!({
            "type": if assistant_message { "output_text" } else { "input_text" },
            "text": text
        })),
        ContentBlock::Image { url, detail } => {
            if assistant_message {
                return Some(json!({"type":"output_text","text":format!("[Image: {url}]"),}));
            }
            let mut value = json!({"type":"input_image","image_url":url});
            if let Some(detail) = detail {
                value["detail"] = json!(detail);
            }
            Some(value)
        }
        ContentBlock::GeneratedImage { data, media_type } => {
            if assistant_message {
                return Some(json!({"type":"output_text","text":"[Generated image]"}));
            }
            Some(
                json!({"type":"input_image","image_url":format!("data:{media_type};base64,{data}")}),
            )
        }
        ContentBlock::Document { source, filename } => {
            if assistant_message {
                let label = filename
                    .as_deref()
                    .map(|filename| format!("[Document: {filename}]"))
                    .unwrap_or_else(|| "[Document]".to_owned());
                return Some(json!({"type":"output_text","text":label}));
            }
            let mut value = match source {
                DocumentSource::Url { url } => json!({"type":"input_file","file_url":url}),
                DocumentSource::Base64 { media_type, data } => {
                    json!({"type":"input_file","file_data":format!("data:{media_type};base64,{data}")})
                }
                DocumentSource::Text { text } => {
                    let encoded =
                        base64::Engine::encode(&base64::engine::general_purpose::STANDARD, text);
                    json!({"type":"input_file","file_data":format!("data:text/plain;base64,{encoded}")})
                }
            };
            if let Some(filename) = filename {
                value["filename"] = json!(filename);
            }
            Some(value)
        }
        ContentBlock::ToolResult { .. } => None,
        ContentBlock::Reasoning { text } => Some(json!({
            "type": if assistant_message { "output_text" } else { "input_text" },
            "text": text
        })),
        ContentBlock::Thinking { .. } | ContentBlock::RedactedThinking { .. } => {
            Some(internal_thinking_block(block))
        }
        ContentBlock::ToolCall { .. } | ContentBlock::ReasoningDetails { .. } => None,
    }
}
