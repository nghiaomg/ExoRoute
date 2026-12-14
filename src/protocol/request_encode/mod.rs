//! Per-protocol request encoders behind [`RequestEncoder`].
//!
//! Each client protocol owns one encoder module; the [`ENCODERS`] registry
//! is the only dispatch table. Adding a protocol means adding one encoder
//! module and one registry row — no other file learns a new match arm.
//! The shared guards and option tables stay here because every encoder
//! enforces them before delegating to its own body builder.

use super::parse::CanonicalToolChoice;
use super::*;

pub(crate) mod chat;
pub(crate) mod messages;
pub(crate) mod responses;

/// One request encoder per client protocol. Implementations own the wire
/// shape for their protocol only; cross-protocol option translation stays
/// in the dispatcher guard below so behaviour cannot drift per encoder.
pub(crate) trait RequestEncoder: Sync {
    fn encode_request(&self, request: &CanonicalRequest, model: &str) -> Result<Value, String>;
    fn encode_tool_choice(&self, value: &Value) -> Result<Value, String>;
}

/// Upstream-facing request encoding. This extends the client-protocol
/// encoders with provider-only wire formats such as Google, and owns the
/// thinking-block restrictions that formerly lived in the protocol root.
pub(crate) trait UpstreamRequestEncoder: Sync {
    fn encode_upstream_request(
        &self,
        request: &CanonicalRequest,
        model: &str,
    ) -> Result<Value, String>;
    /// Messages restricts thinking blocks to assistant history.
    fn restricts_thinking_to_assistant(&self) -> bool {
        false
    }
    /// Only Messages can preserve a redacted thinking block.
    fn preserves_redacted_thinking(&self) -> bool {
        false
    }
}

struct ChatEncoder;
struct ResponsesEncoder;
struct MessagesEncoder;

impl RequestEncoder for ChatEncoder {
    fn encode_request(&self, request: &CanonicalRequest, model: &str) -> Result<Value, String> {
        chat::encode(request, model)
    }
    fn encode_tool_choice(&self, value: &Value) -> Result<Value, String> {
        match super::parse::parse_tool_choice(value)? {
            CanonicalToolChoice::Auto => Ok(json!("auto")),
            CanonicalToolChoice::None => Ok(json!("none")),
            CanonicalToolChoice::Required => Ok(json!("required")),
            CanonicalToolChoice::Named(name) => {
                Ok(json!({"type":"function","function":{"name":name}}))
            }
        }
    }
}

impl RequestEncoder for ResponsesEncoder {
    fn encode_request(&self, request: &CanonicalRequest, model: &str) -> Result<Value, String> {
        responses::encode(request, model)
    }
    fn encode_tool_choice(&self, value: &Value) -> Result<Value, String> {
        match super::parse::parse_tool_choice(value)? {
            CanonicalToolChoice::Auto => Ok(json!("auto")),
            CanonicalToolChoice::None => Ok(json!("none")),
            CanonicalToolChoice::Required => Ok(json!("required")),
            CanonicalToolChoice::Named(name) => Ok(json!({"type":"function","name":name})),
        }
    }
}

impl RequestEncoder for MessagesEncoder {
    fn encode_request(&self, request: &CanonicalRequest, model: &str) -> Result<Value, String> {
        messages::encode(request, model)
    }
    fn encode_tool_choice(&self, value: &Value) -> Result<Value, String> {
        match super::parse::parse_tool_choice(value)? {
            CanonicalToolChoice::Auto => Ok(json!({"type":"auto"})),
            CanonicalToolChoice::None => {
                Err("Anthropic Messages cannot represent tool_choice 'none'".to_owned())
            }
            CanonicalToolChoice::Required => Ok(json!({"type":"any"})),
            CanonicalToolChoice::Named(name) => Ok(json!({"type":"tool","name":name})),
        }
    }
}

/// Static registry: the single dispatch table from client protocol to its
/// encoder. A new protocol registers here; callers never match on it.
static ENCODERS: &[(Protocol, &dyn RequestEncoder)] = &[
    (Protocol::ChatCompletions, &ChatEncoder),
    (Protocol::Responses, &ResponsesEncoder),
    (Protocol::Messages, &MessagesEncoder),
];

struct GoogleRequestEncoder;

impl UpstreamRequestEncoder for GoogleRequestEncoder {
    fn encode_upstream_request(
        &self,
        request: &CanonicalRequest,
        model: &str,
    ) -> Result<Value, String> {
        super::google::encode_request(request, model)
    }
}

impl UpstreamRequestEncoder for ChatEncoder {
    fn encode_upstream_request(
        &self,
        request: &CanonicalRequest,
        model: &str,
    ) -> Result<Value, String> {
        self.encode_request(request, model)
    }
}

impl UpstreamRequestEncoder for ResponsesEncoder {
    fn encode_upstream_request(
        &self,
        request: &CanonicalRequest,
        model: &str,
    ) -> Result<Value, String> {
        self.encode_request(request, model)
    }
}

impl UpstreamRequestEncoder for MessagesEncoder {
    fn encode_upstream_request(
        &self,
        request: &CanonicalRequest,
        model: &str,
    ) -> Result<Value, String> {
        self.encode_request(request, model)
    }

    fn restricts_thinking_to_assistant(&self) -> bool {
        true
    }

    fn preserves_redacted_thinking(&self) -> bool {
        true
    }
}

static UPSTREAM_ENCODERS: &[(UpstreamProtocol, &dyn UpstreamRequestEncoder)] = &[
    (UpstreamProtocol::ChatCompletions, &ChatEncoder),
    (UpstreamProtocol::Responses, &ResponsesEncoder),
    (UpstreamProtocol::Messages, &MessagesEncoder),
    (
        UpstreamProtocol::GoogleGenerateContent,
        &GoogleRequestEncoder,
    ),
];

pub(crate) fn upstream_request_encoder(
    protocol: UpstreamProtocol,
) -> Option<&'static dyn UpstreamRequestEncoder> {
    UPSTREAM_ENCODERS
        .iter()
        .find(|(candidate, _)| *candidate == protocol)
        .map(|(_, encoder)| *encoder)
}

pub(crate) fn request_encoder(protocol: Protocol) -> Option<&'static dyn RequestEncoder> {
    ENCODERS
        .iter()
        .find(|(candidate, _)| *candidate == protocol)
        .map(|(_, encoder)| *encoder)
}

/// Native options that are meaningful in Responses or Messages requests but
/// cannot be represented in every protocol. A Responses/Messages source with
/// one of these historically had it dropped on a cross-protocol translation;
/// keep that behavior instead of turning a formerly valid request into an
/// error. Chat-sourced requests keep the stricter unknown-option check below.
const CROSS_PROTOCOL_NATIVE_OPTIONS: &[&str] = &[
    "previous_response_id",
    "store",
    "parallel_tool_calls",
    "top_k",
    "thinking",
    "enable_thinking",
    "reasoning",
    "reasoning_effort",
    "effort",
    "verbosity",
    "response_format",
    "truncation",
    "user",
    "text",
    "background",
    "include",
    "container",
    "output_config",
    "max_tool_calls",
    "safety_identifier",
    "prompt",
    "service_tier",
];

/// Responses options that `apply_responses_metadata` normalizes rather than
/// forwarding byte-for-byte. Every other Responses-native field is forwarded
/// verbatim so same-protocol requests keep their own options.
const RESPONSES_NORMALIZED_OPTIONS: &[&str] = &[
    "effort",
    "reasoning_effort",
    "reasoning",
    "thinking",
    "enable_thinking",
    "verbosity",
    "response_format",
    "store",
    "parallel_tool_calls",
    "prompt_cache_key",
];

pub(crate) fn unsafe_forwarding_option(key: &str) -> bool {
    let lower = key.to_ascii_lowercase();
    !super::request_metadata::SAFE_PASSTHROUGH_OPTIONS
        .iter()
        .any(|name| name.eq_ignore_ascii_case(&lower))
        && (lower.contains("key")
            || lower.contains("token")
            || lower.contains("authorization")
            || lower.contains("secret"))
}

/// Responses identifiers are routing hints, not content. Validate them before
/// forwarding so a malformed JSON value cannot reach the provider body.
pub(crate) fn validate_native_identifier(key: &str, value: &Value) -> Result<(), String> {
    let Some(text) = value.as_str() else {
        return if value.is_null() {
            Ok(())
        } else {
            Err(format!("request option '{key}' must be a string"))
        };
    };
    if text.trim().is_empty()
        || !text.is_ascii()
        || text.chars().count() > super::request_metadata::MAX_SAFE_PASSTHROUGH_VALUE_CHARS
    {
        return Err(format!(
            "request option '{key}' must be a non-empty ASCII string of at most {} characters",
            super::request_metadata::MAX_SAFE_PASSTHROUGH_VALUE_CHARS
        ));
    }
    Ok(())
}

/// Shared guards and option tables for every encoder: rejects untranslatable
/// protocol-specific options before delegating to the target encoder.
fn reject_untranslatable_options(
    protocol: Protocol,
    request: &CanonicalRequest,
) -> Result<(), String> {
    if protocol != request.source_protocol
        && protocol != Protocol::Responses
        && request.metadata.keys().any(|key| {
            let native_droppable = matches!(
                request.source_protocol,
                Protocol::Responses | Protocol::Messages
            ) && CROSS_PROTOCOL_NATIVE_OPTIONS
                .iter()
                .any(|name| key.eq_ignore_ascii_case(name));
            !native_droppable
                && !super::request_metadata::CHAT_ONLY_DROPPED_OPTIONS
                    .iter()
                    .any(|name| key.eq_ignore_ascii_case(name))
                && !super::request_metadata::SAFE_PASSTHROUGH_OPTIONS
                    .iter()
                    .any(|name| key.eq_ignore_ascii_case(name))
        })
    {
        return Err(
            "request contains protocol-specific options that cannot be translated".to_owned(),
        );
    }
    Ok(())
}

/// One-line dispatcher: guard, then the registered encoder for `protocol`.
pub(crate) fn encode_openai_family_request(
    protocol: Protocol,
    request: &CanonicalRequest,
    model: &str,
) -> Result<Value, String> {
    reject_untranslatable_options(protocol, request)?;
    request_encoder(protocol)
        .ok_or("upstream protocol cannot encode this request")?
        .encode_request(request, model)
}

pub(crate) fn contains_document(block: &ContentBlock) -> bool {
    match block {
        ContentBlock::Document { .. } => true,
        ContentBlock::ToolResult { content, .. } => content.iter().any(contains_document),
        _ => false,
    }
}

pub(crate) fn is_non_text_media(block: &ContentBlock) -> bool {
    matches!(
        block,
        ContentBlock::Image { .. }
            | ContentBlock::Document { .. }
            | ContentBlock::GeneratedImage { .. }
    )
}

pub(crate) fn copy_options(request: &CanonicalRequest, target: &mut Value, responses: bool) {
    if let Some(v) = request.temperature {
        target["temperature"] = json!(v);
    }
    if let Some(v) = request.top_p {
        target["top_p"] = json!(v);
    }
    if let Some(v) = request.max_tokens {
        target[if responses {
            "max_output_tokens"
        } else {
            "max_tokens"
        }] = json!(v);
    }
    if !request.stop.is_empty() && !responses {
        target["stop"] = json!(request.stop);
    }
}

pub(crate) use chat::{chat_content_part_is_empty, content_to_chat, encode_chat_message};
pub(crate) use messages::{anthropic_content_block_is_empty, content_to_anthropic};
