//! Google GenerateContent codec, split by conversion direction. Provider-side
//! request encoding and response decoding are independent of the Gemini client
//! surface, which decodes client requests and encodes client responses. Helpers
//! shared by these directions (inline data validation, finish reasons, usage)
//! live in [`shared`].

use super::*;

mod client_request;
mod client_response;
mod request;
mod response;
mod shared;

#[path = "tests.rs"]
#[cfg(test)]
mod tests;

pub(in crate::protocol) use client_request::decode_request as decode_google_request;
pub(crate) use client_response::{
    encode_response as encode_google_response, gemini_finish_reason, gemini_usage_metadata,
};
pub(in crate::protocol) use request::encode_request;
pub(in crate::protocol) use response::decode_response;
