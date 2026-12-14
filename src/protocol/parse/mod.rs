//! Wire-shape parsing helpers split by concern: content blocks and scalar
//! fields, tool definitions and choices, and usage accounting.
//!
//! The split mirrors what changes independently: a new content-part shape
//! touches only `content`, a new tool shape only `tools`, and a new usage
//! accounting rule only `usage`. `protocol::mod` re-exports the flat
//! crate-visible surface so existing callers keep one path.

pub mod content;
pub mod tools;
pub mod usage;

pub(crate) use content::{
    optional_bool, optional_f32, optional_u32, parse_content, parse_role, string_field,
};
pub(crate) use tools::{
    CanonicalToolChoice, parse_chat_tools, parse_messages_tools, parse_response_tools,
    parse_tool_choice, validate_openai_function_name,
};
pub(crate) use usage::{
    cache_input_token_total, inclusive_input_tokens, parse_cached_input_tokens,
    parse_cost_micro_usd, parse_string_list, parse_usage, uncached_input_tokens,
};

// Content parsing stays reachable for the sibling codecs that share it.
pub(crate) use content::{
    decode_base64, parse_anthropic_document, parse_content_part, parse_data_uri,
    parse_responses_file, validate_image_url,
};
