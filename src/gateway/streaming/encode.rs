use super::gemini_client::GeminiStreamEncoder;
use super::*;

/// Client-protocol stream encoding behind a static registry. Each client
/// protocol owns its start/text/finish frames; public helpers resolve the
/// registered encoder instead of matching on the protocol.
pub(crate) trait ClientStreamEncoder: Sync {
    fn stream_start(&self, id: &str, model: &str) -> String;
    fn stream_text(&self, id: &str, model: &str, text: &str) -> String;
    fn stream_finish(
        &self,
        id: &str,
        model: &str,
        finish_reason: &str,
        usage: Option<(u64, u64, u64, u64)>,
        cost_micro_usd: Option<i64>,
        response_output: Option<&[Value]>,
    ) -> String;
    fn stream_error(&self, message: &str) -> String {
        format!(
            "event: error\ndata: {}\n\n",
            json!({"type":"error","error":{"type":"upstream_error","message":message}})
        )
    }
    fn keepalive_frame(&self) -> &'static str {
        ": keep-alive\n\n"
    }
    #[allow(clippy::too_many_arguments)]
    fn tool_call_events(
        &self,
        _call: &GoogleStreamToolCall,
        _index: usize,
        _response_id: &str,
        _model: &str,
        _has_response_text: bool,
        _message_text_started: bool,
        _arguments: &str,
    ) -> (Vec<Bytes>, Option<Value>) {
        (Vec::new(), None)
    }
    fn messages_block_start(
        &self,
        _block: &MessagesStreamBlock,
        _response_id: &str,
        _model: &str,
        _content_block: &Value,
    ) -> Option<Bytes> {
        None
    }
    fn messages_text_delta(&self, _block: &MessagesStreamBlock, _text: &str) -> Option<Bytes> {
        None
    }
    fn messages_thinking_delta(
        &self,
        _block: &MessagesStreamBlock,
        _text: &str,
        _response_id: &str,
        _model: &str,
    ) -> Option<Bytes> {
        None
    }
    fn messages_signature_delta(
        &self,
        _block: &MessagesStreamBlock,
        _signature: &str,
    ) -> Option<Bytes> {
        None
    }
    fn messages_tool_delta(
        &self,
        _block: &MessagesStreamBlock,
        _arguments: &str,
        _response_id: &str,
        _model: &str,
    ) -> Option<Bytes> {
        None
    }
    fn messages_block_stop(&self, _block: &MessagesStreamBlock) -> Vec<Bytes> {
        Vec::new()
    }
    fn tracks_open_message_blocks(&self) -> bool {
        false
    }
    fn is_messages_client(&self) -> bool {
        false
    }
    fn is_responses_client(&self) -> bool {
        false
    }
    fn is_chat_client(&self) -> bool {
        false
    }
    fn uses_plain_start(&self) -> bool {
        true
    }
    fn uses_done_sentinel(&self) -> bool {
        false
    }
    fn wants_buffered_output_slot(&self) -> bool {
        false
    }
    fn reserves_open_tool_blocks(&self) -> bool {
        false
    }
}

struct ChatStreamEncoder;
struct ResponsesStreamEncoder;
struct MessagesStreamEncoder;

impl ClientStreamEncoder for ChatStreamEncoder {
    fn stream_start(&self, id: &str, model: &str) -> String {
        format!(
            "data: {}\n\n",
            json!({"id":id,"object":"chat.completion.chunk","model":model,"choices":[{"index":0,"delta":{"role":"assistant"},"finish_reason":null}]})
        )
    }

    fn stream_text(&self, id: &str, model: &str, text: &str) -> String {
        format!(
            "data: {}\n\n",
            json!({"id":id,"object":"chat.completion.chunk","model":model,"choices":[{"index":0,"delta":{"content":text},"finish_reason":null}]})
        )
    }

    fn stream_finish(
        &self,
        id: &str,
        model: &str,
        finish_reason: &str,
        _usage: Option<(u64, u64, u64, u64)>,
        _cost_micro_usd: Option<i64>,
        _response_output: Option<&[Value]>,
    ) -> String {
        format!(
            "data: {}\n\n",
            json!({"id":id,"object":"chat.completion.chunk","model":model,"choices":[{"index":0,"delta":{},"finish_reason":chat_stream_finish_reason(finish_reason)}]})
        )
    }

    fn tool_call_events(
        &self,
        call: &GoogleStreamToolCall,
        index: usize,
        response_id: &str,
        model: &str,
        _has_response_text: bool,
        _message_text_started: bool,
        arguments: &str,
    ) -> (Vec<Bytes>, Option<Value>) {
        (
            vec![Bytes::from(format!(
                "data: {}\n\n",
                json!({"id":response_id,"object":"chat.completion.chunk","model":model,"choices":[{"index":index,"delta":{"tool_calls":[{"index":index,"id":call.id,"type":"function","function":{"name":call.name,"arguments":arguments}}]},"finish_reason":null}]})
            ))],
            None,
        )
    }

    fn messages_block_start(
        &self,
        block: &MessagesStreamBlock,
        response_id: &str,
        model: &str,
        _content_block: &Value,
    ) -> Option<Bytes> {
        if block.kind != MessagesStreamBlockKind::ToolUse {
            return None;
        }
        Some(Bytes::from(format!(
            "data: {}\n\n",
            json!({"id":response_id,"object":"chat.completion.chunk","model":model,"choices":[{"index":0,"delta":{"tool_calls":[{"index":block.output_index,"id":block.id.as_deref().unwrap_or(""),"type":"function","function":{"name":block.name.as_deref().unwrap_or(""),"arguments":""}}]},"finish_reason":null}]})
        )))
    }

    fn messages_thinking_delta(
        &self,
        _block: &MessagesStreamBlock,
        text: &str,
        response_id: &str,
        model: &str,
    ) -> Option<Bytes> {
        Some(Bytes::from(encode_chat_stream_reasoning_delta(
            response_id,
            model,
            Some(text),
            None,
        )))
    }

    fn messages_tool_delta(
        &self,
        block: &MessagesStreamBlock,
        arguments: &str,
        response_id: &str,
        model: &str,
    ) -> Option<Bytes> {
        Some(Bytes::from(format!(
            "data: {}\n\n",
            json!({"id":response_id,"object":"chat.completion.chunk","model":model,"choices":[{"index":0,"delta":{"tool_calls":[{"index":block.output_index,"function":{"arguments":arguments}}]},"finish_reason":null}]})
        )))
    }
    fn is_chat_client(&self) -> bool {
        true
    }
    fn uses_done_sentinel(&self) -> bool {
        true
    }
}

impl ClientStreamEncoder for ResponsesStreamEncoder {
    fn stream_start(&self, id: &str, model: &str) -> String {
        format!(
            "event: response.created\ndata: {}\n\n",
            json!({"type":"response.created","response":{"id":id,"object":"response","status":"in_progress","model":model,"output":[]}})
        )
    }

    fn stream_text(&self, id: &str, _model: &str, text: &str) -> String {
        let _ = id;
        format!(
            "event: response.output_text.delta\ndata: {}\n\n",
            json!({"type":"response.output_text.delta","item_id":"msg_0","output_index":0,"content_index":0,"delta":text})
        )
    }

    fn stream_finish(
        &self,
        id: &str,
        model: &str,
        finish_reason: &str,
        usage: Option<(u64, u64, u64, u64)>,
        cost_micro_usd: Option<i64>,
        response_output: Option<&[Value]>,
    ) -> String {
        let _ = id;
        format!(
            "event: response.completed\ndata: {}\n\n",
            json!({"type":"response.completed","response":{"id":id,"object":"response","status":if finish_reason=="length" {"incomplete"} else {"completed"},"model":model,"finish_reason":finish_reason,"output":response_output.unwrap_or(&[]),"usage":usage.map(|(input,output,cached,cache_input)|{
                let input_tokens = inclusive_input_tokens(input, cache_input);
                json!({"input_tokens":input_tokens,"output_tokens":output,"total_tokens":input_tokens.saturating_add(output),"input_tokens_details":{"cached_tokens":cached},"cost":cost_micro_usd.map(|value| value as f64 / 1_000_000.0)})
            }).unwrap_or(Value::Null)}})
        )
    }

    fn tool_call_events(
        &self,
        call: &GoogleStreamToolCall,
        index: usize,
        _response_id: &str,
        _model: &str,
        has_response_text: bool,
        _message_text_started: bool,
        arguments: &str,
    ) -> (Vec<Bytes>, Option<Value>) {
        let output_index = usize::from(has_response_text) + index;
        let item_id = format!("fc_{output_index}");
        let initial_item = json!({"id":item_id,"type":"function_call","status":"in_progress","call_id":call.id,"name":call.name,"arguments":""});
        let final_item = json!({"id":item_id,"type":"function_call","status":"completed","call_id":call.id,"name":call.name,"arguments":arguments});
        let events = vec![
            Bytes::from(format!(
                "event: response.output_item.added\ndata: {}\n\n",
                json!({"type":"response.output_item.added","output_index":output_index,"item":initial_item})
            )),
            Bytes::from(format!(
                "event: response.function_call_arguments.delta\ndata: {}\n\n",
                json!({"type":"response.function_call_arguments.delta","item_id":item_id,"output_index":output_index,"delta":arguments})
            )),
            Bytes::from(format!(
                "event: response.function_call_arguments.done\ndata: {}\n\n",
                json!({"type":"response.function_call_arguments.done","item_id":item_id,"output_index":output_index,"arguments":arguments})
            )),
            Bytes::from(format!(
                "event: response.output_item.done\ndata: {}\n\n",
                json!({"type":"response.output_item.done","output_index":output_index,"item":final_item.clone()})
            )),
        ];
        (events, Some(final_item))
    }

    fn messages_block_start(
        &self,
        block: &MessagesStreamBlock,
        _response_id: &str,
        _model: &str,
        _content_block: &Value,
    ) -> Option<Bytes> {
        match block.kind {
            MessagesStreamBlockKind::Thinking => Some(Bytes::from(format!(
                "event: response.output_item.added\ndata: {}\n\n",
                json!({"type":"response.output_item.added","output_index":block.output_index,"item":{"id":format!("rs_{}",block.output_index),"type":"reasoning","status":"in_progress","summary":[]}})
            ))),
            MessagesStreamBlockKind::ToolUse => Some(Bytes::from(format!(
                "event: response.output_item.added\ndata: {}\n\n",
                json!({"type":"response.output_item.added","output_index":block.output_index,"item":{"id":format!("fc_{}",block.output_index),"type":"function_call","status":"in_progress","call_id":block.id.as_deref().unwrap_or(""),"name":block.name.as_deref().unwrap_or(""),"arguments":""}})
            ))),
            _ => None,
        }
    }

    fn messages_thinking_delta(
        &self,
        block: &MessagesStreamBlock,
        text: &str,
        _response_id: &str,
        _model: &str,
    ) -> Option<Bytes> {
        Some(Bytes::from(format!(
            "event: response.reasoning_summary_text.delta\ndata: {}\n\n",
            json!({"type":"response.reasoning_summary_text.delta","item_id":format!("rs_{}",block.output_index),"output_index":block.output_index,"summary_index":0,"delta":text})
        )))
    }

    fn messages_tool_delta(
        &self,
        block: &MessagesStreamBlock,
        arguments: &str,
        _response_id: &str,
        _model: &str,
    ) -> Option<Bytes> {
        Some(Bytes::from(format!(
            "event: response.function_call_arguments.delta\ndata: {}\n\n",
            json!({"type":"response.function_call_arguments.delta","item_id":format!("fc_{}",block.output_index),"output_index":block.output_index,"delta":arguments})
        )))
    }

    fn messages_block_stop(&self, block: &MessagesStreamBlock) -> Vec<Bytes> {
        match block.kind {
            MessagesStreamBlockKind::ToolUse => vec![Bytes::from(format!(
                "event: response.function_call_arguments.done\ndata: {}\n\nevent: response.output_item.done\ndata: {}\n\n",
                json!({"type":"response.function_call_arguments.done","item_id":format!("fc_{}",block.output_index),"output_index":block.output_index,"arguments":block.arguments}),
                json!({"type":"response.output_item.done","output_index":block.output_index,"item":{"id":format!("fc_{}",block.output_index),"type":"function_call","status":"completed","call_id":block.id.as_deref().unwrap_or(""),"name":block.name.as_deref().unwrap_or(""),"arguments":block.arguments}})
            ))],
            MessagesStreamBlockKind::Thinking => vec![Bytes::from(format!(
                "event: response.output_item.done\ndata: {}\n\n",
                json!({"type":"response.output_item.done","output_index":block.output_index,"item":{"id":format!("rs_{}",block.output_index),"type":"reasoning","status":"completed","summary":[{"type":"summary_text","text":block.text}]}})
            ))],
            _ => Vec::new(),
        }
    }
    fn is_responses_client(&self) -> bool {
        true
    }
    fn wants_buffered_output_slot(&self) -> bool {
        true
    }
}

impl ClientStreamEncoder for MessagesStreamEncoder {
    fn stream_start(&self, _id: &str, _model: &str) -> String {
        String::new()
    }

    fn stream_text(&self, _id: &str, _model: &str, text: &str) -> String {
        format!(
            "event: content_block_delta\ndata: {}\n\n",
            json!({"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":text}})
        )
    }

    fn stream_finish(
        &self,
        _id: &str,
        _model: &str,
        finish_reason: &str,
        usage: Option<(u64, u64, u64, u64)>,
        cost_micro_usd: Option<i64>,
        _response_output: Option<&[Value]>,
    ) -> String {
        let (input, output, cached, cache_input) = usage.unwrap_or((0, 0, 0, 0));
        messages_stream_finish(
            finish_reason,
            input,
            output,
            cached,
            cache_input,
            cost_micro_usd,
            &[],
        )
    }

    fn keepalive_frame(&self) -> &'static str {
        "event: ping\ndata: {\"type\":\"ping\"}\n\n"
    }

    fn tool_call_events(
        &self,
        call: &GoogleStreamToolCall,
        index: usize,
        _response_id: &str,
        _model: &str,
        _has_response_text: bool,
        message_text_started: bool,
        arguments: &str,
    ) -> (Vec<Bytes>, Option<Value>) {
        let output_index = usize::from(message_text_started) + index;
        (
            vec![
                Bytes::from(format!(
                    "event: content_block_start\ndata: {}\n\n",
                    json!({"type":"content_block_start","index":output_index,"content_block":{"type":"tool_use","id":call.id,"name":call.name,"input":{}}})
                )),
                Bytes::from(format!(
                    "event: content_block_delta\ndata: {}\n\n",
                    json!({"type":"content_block_delta","index":output_index,"delta":{"type":"input_json_delta","partial_json":arguments}})
                )),
                Bytes::from(format!(
                    "event: content_block_stop\ndata: {}\n\n",
                    json!({"type":"content_block_stop","index":output_index})
                )),
            ],
            None,
        )
    }

    fn messages_block_start(
        &self,
        block: &MessagesStreamBlock,
        _response_id: &str,
        _model: &str,
        content_block: &Value,
    ) -> Option<Bytes> {
        let frame = match block.kind {
            MessagesStreamBlockKind::Text => format!(
                "event: content_block_start\ndata: {}\n\n",
                json!({"type":"content_block_start","index":block.output_index,"content_block":{"type":"text","text":""}})
            ),
            MessagesStreamBlockKind::Thinking => format!(
                "event: content_block_start\ndata: {}\n\n",
                json!({"type":"content_block_start","index":block.output_index,"content_block":{"type":"thinking","thinking":""}})
            ),
            MessagesStreamBlockKind::RedactedThinking => format!(
                "event: content_block_start\ndata: {}\n\n",
                json!({"type":"content_block_start","index":block.output_index,"content_block":{"type":"redacted_thinking","data":content_block.get("data").cloned().unwrap_or(Value::String(String::new()))}})
            ),
            MessagesStreamBlockKind::ToolUse => format!(
                "event: content_block_start\ndata: {}\n\n",
                json!({"type":"content_block_start","index":block.output_index,"content_block":{"type":"tool_use","id":block.id.as_deref().unwrap_or(""),"name":block.name.as_deref().unwrap_or(""),"input":{}}})
            ),
        };
        Some(Bytes::from(frame))
    }

    fn messages_text_delta(&self, block: &MessagesStreamBlock, text: &str) -> Option<Bytes> {
        Some(Bytes::from(format!(
            "event: content_block_delta\ndata: {}\n\n",
            json!({"type":"content_block_delta","index":block.output_index,"delta":{"type":"text_delta","text":text}})
        )))
    }

    fn messages_thinking_delta(
        &self,
        block: &MessagesStreamBlock,
        text: &str,
        _response_id: &str,
        _model: &str,
    ) -> Option<Bytes> {
        Some(Bytes::from(format!(
            "event: content_block_delta\ndata: {}\n\n",
            json!({"type":"content_block_delta","index":block.output_index,"delta":{"type":"thinking_delta","thinking":text}})
        )))
    }

    fn messages_signature_delta(
        &self,
        block: &MessagesStreamBlock,
        signature: &str,
    ) -> Option<Bytes> {
        Some(Bytes::from(format!(
            "event: content_block_delta\ndata: {}\n\n",
            json!({"type":"content_block_delta","index":block.output_index,"delta":{"type":"signature_delta","signature":signature}})
        )))
    }

    fn messages_tool_delta(
        &self,
        block: &MessagesStreamBlock,
        arguments: &str,
        _response_id: &str,
        _model: &str,
    ) -> Option<Bytes> {
        Some(Bytes::from(format!(
            "event: content_block_delta\ndata: {}\n\n",
            json!({"type":"content_block_delta","index":block.output_index,"delta":{"type":"input_json_delta","partial_json":arguments}})
        )))
    }

    fn messages_block_stop(&self, block: &MessagesStreamBlock) -> Vec<Bytes> {
        vec![Bytes::from(format!(
            "event: content_block_stop\ndata: {}\n\n",
            json!({"type":"content_block_stop","index":block.output_index})
        ))]
    }

    fn tracks_open_message_blocks(&self) -> bool {
        true
    }
    fn is_messages_client(&self) -> bool {
        true
    }
    fn uses_plain_start(&self) -> bool {
        false
    }
    fn reserves_open_tool_blocks(&self) -> bool {
        true
    }
}

static CLIENT_STREAM_ENCODERS: &[(Protocol, &dyn ClientStreamEncoder)] = &[
    (Protocol::ChatCompletions, &ChatStreamEncoder),
    (Protocol::Responses, &ResponsesStreamEncoder),
    (Protocol::Messages, &MessagesStreamEncoder),
    (Protocol::GoogleGenerateContent, &GeminiStreamEncoder),
];

pub(crate) fn client_stream_encoder(
    protocol: Protocol,
) -> Option<&'static dyn ClientStreamEncoder> {
    CLIENT_STREAM_ENCODERS
        .iter()
        .find(|(candidate, _)| *candidate == protocol)
        .map(|(_, encoder)| *encoder)
}

pub(crate) fn encode_stream_start(protocol: Protocol, id: &str, model: &str) -> String {
    client_stream_encoder(protocol)
        .expect("every client protocol registers a stream encoder")
        .stream_start(id, model)
}

pub(crate) fn encode_stream_text(protocol: Protocol, id: &str, model: &str, text: &str) -> String {
    client_stream_encoder(protocol)
        .expect("every client protocol registers a stream encoder")
        .stream_text(id, model, text)
}

pub(crate) fn encode_stream_finish(
    protocol: Protocol,
    id: &str,
    model: &str,
    finish_reason: &str,
    usage: Option<(u64, u64, u64, u64)>,
    cost_micro_usd: Option<i64>,
    response_output: Option<&[Value]>,
) -> String {
    client_stream_encoder(protocol)
        .expect("every client protocol registers a stream encoder")
        .stream_finish(
            id,
            model,
            finish_reason,
            usage,
            cost_micro_usd,
            response_output,
        )
}

pub(crate) fn chat_stream_finish_reason(reason: &str) -> &'static str {
    if reason.contains("tool") || reason.contains("function_call") {
        "tool_calls"
    } else if reason.contains("length") || reason.contains("max_tokens") {
        "length"
    } else if reason.contains("content_filter") {
        "content_filter"
    } else {
        "stop"
    }
}

pub(crate) fn encode_stream_usage(
    input_tokens: u64,
    output_tokens: u64,
    cached_tokens: u64,
    cache_input_tokens: u64,
    cost_micro_usd: Option<i64>,
) -> String {
    let prompt_tokens = inclusive_input_tokens(input_tokens, cache_input_tokens);
    format!(
        "data: {}\n\n",
        json!({"choices":[],"usage":{"prompt_tokens":prompt_tokens,"completion_tokens":output_tokens,"total_tokens":prompt_tokens.saturating_add(output_tokens),"prompt_tokens_details":{"cached_tokens":cached_tokens},"cost":cost_micro_usd.map(|value| value as f64 / 1_000_000.0)}})
    )
}

pub(crate) fn messages_stream_start(
    id: &str,
    model: &str,
    input_tokens: u64,
    cached_tokens: u64,
    cache_input_tokens: u64,
) -> String {
    format!(
        "event: message_start\ndata: {}\n\n",
        json!({"type":"message_start","message":{"id":id,"type":"message","role":"assistant","model":model,"content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":uncached_input_tokens(input_tokens, cache_input_tokens, cached_tokens),"output_tokens":0,"cache_read_input_tokens":cached_tokens}}})
    )
}

pub(crate) fn messages_text_start(index: usize) -> String {
    format!(
        "event: content_block_start\ndata: {}\n\n",
        json!({"type":"content_block_start","index":index,"content_block":{"type":"text","text":""}})
    )
}

pub(crate) fn messages_stream_finish(
    reason: &str,
    input_tokens: u64,
    output_tokens: u64,
    cached_tokens: u64,
    cache_input_tokens: u64,
    cost_micro_usd: Option<i64>,
    open_blocks: &[usize],
) -> String {
    let stop_reason = if reason.contains("tool") {
        "tool_use"
    } else if reason.contains("length") || reason.contains("max_tokens") {
        "max_tokens"
    } else if reason.contains("stop_sequence") {
        "stop_sequence"
    } else {
        "end_turn"
    };
    let mut output = String::new();
    for index in open_blocks {
        output.push_str(&format!(
            "event: content_block_stop\ndata: {}\n\n",
            json!({"type":"content_block_stop","index":index})
        ));
    }
    output.push_str(&format!(
        "event: message_delta\ndata: {}\n\nevent: message_stop\ndata: {}\n\n",
        json!({"type":"message_delta","delta":{"stop_reason":stop_reason,"stop_sequence":null},"usage":{"input_tokens":uncached_input_tokens(input_tokens, cache_input_tokens, cached_tokens),"output_tokens":output_tokens,"cache_read_input_tokens":cached_tokens,"cost":cost_micro_usd.map(|value| value as f64 / 1_000_000.0)}}),
        json!({"type":"message_stop"})
    ));
    output
}

pub(crate) fn encode_stream_error(protocol: Protocol, message: &str) -> String {
    client_stream_encoder(protocol)
        .expect("every client protocol registers a stream encoder")
        .stream_error(message)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Registry invariant behind the production `expect` calls in this
    /// module: every client protocol has a stream encoder. Adding a
    /// `Protocol` variant without registering an encoder fails here.
    #[test]
    fn every_client_protocol_registers_a_stream_encoder() {
        for protocol in [
            Protocol::ChatCompletions,
            Protocol::Responses,
            Protocol::Messages,
        ] {
            assert!(
                client_stream_encoder(protocol).is_some(),
                "missing stream encoder for {protocol:?}"
            );
        }
    }
}
