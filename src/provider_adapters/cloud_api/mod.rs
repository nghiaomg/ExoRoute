use super::*;
use crate::infra::db::stores::{ProviderModelStore, ProviderReadStore};
use crate::protocol::Protocol;
use reqwest::header::HeaderValue;

#[cfg(test)]
mod tests;

pub(crate) fn cloud_api_endpoint(base_url: &str, suffix: &str) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(base_url.trim())
        .map_err(|error| format!("invalid provider URL: {error}"))?;
    let current = url.path().trim_end_matches('/');
    let suffix = suffix.trim_start_matches('/');
    let full = if current.is_empty() {
        format!("/{suffix}")
    } else if current.ends_with(suffix) {
        current.to_owned()
    } else {
        format!("{current}/{suffix}")
    };
    url.set_path(&full);
    Ok(url)
}

pub(super) fn validate_cloud_api_config(
    preset: &ProviderPreset,
    auth_type: &str,
    preferred_protocol: &str,
    supported_protocols: &[String],
    allowed_protocols: &[&str],
) -> Result<(), &'static str> {
    if !preset.supported_auth_types.contains(&auth_type) {
        return Err("authentication type is not supported by this provider");
    }
    if supported_protocols.is_empty()
        || !supported_protocols.iter().any(|p| p == preferred_protocol)
        || supported_protocols
            .iter()
            .any(|p| !allowed_protocols.contains(&p.as_str()))
    {
        return Err("protocol is not supported by this provider");
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// 1. OpenAI Direct API Adapter
// ---------------------------------------------------------------------------

mod anthropic;
mod cerebras;
mod dashscope;
mod deepseek;
mod fireworks;
mod gemini;
mod groq;
mod mistral;
mod openai;
mod perplexity;
mod together;
mod xai;

pub(super) use anthropic::{ANTHROPIC_ADAPTER, AnthropicAdapter};
pub(super) use cerebras::{CEREBRAS_ADAPTER, CerebrasAdapter};
pub(super) use dashscope::{DASHSCOPE_ADAPTER, DashScopeAdapter};
pub(super) use deepseek::{DEEPSEEK_ADAPTER, DeepSeekAdapter};
pub(super) use fireworks::{FIREWORKS_ADAPTER, FireworksAdapter};
pub(super) use gemini::{GEMINI_ADAPTER, GeminiAdapter};
pub(super) use groq::{GROQ_ADAPTER, GroqAdapter};
pub(super) use mistral::{MISTRAL_ADAPTER, MistralAdapter};
pub(super) use openai::{OPENAI_ADAPTER, OpenAiAdapter};
pub(super) use perplexity::{PERPLEXITY_ADAPTER, PerplexityAdapter};
pub(super) use together::{TOGETHER_ADAPTER, TogetherAdapter};
pub(super) use xai::{XAI_ADAPTER, XAiAdapter};
