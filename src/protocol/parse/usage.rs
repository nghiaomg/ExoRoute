use crate::protocol::{
    CanonicalRequest, ContentBlock, DocumentSource, Message, Protocol, Role, Tool, Usage,
};
use serde_json::{Value, json};

pub(crate) fn parse_string_list(value: Option<&Value>) -> Vec<String> {
    match value {
        Some(Value::String(s)) => vec![s.clone()],
        Some(Value::Array(a)) => a
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect(),
        _ => Vec::new(),
    }
}
pub(crate) fn parse_cached_input_tokens(value: &Value) -> Option<u64> {
    value
        .get("prompt_tokens_details")
        .and_then(|details| details.get("cached_tokens"))
        .or_else(|| {
            value
                .get("input_tokens_details")
                .and_then(|details| details.get("cached_tokens"))
        })
        .or_else(|| value.get("cache_read_input_tokens"))
        .or_else(|| value.get("cachedContentTokenCount"))
        .or_else(|| value.get("cached_tokens"))
        .and_then(Value::as_u64)
}

pub(crate) fn cache_input_token_total(value: &Value, input_key: &str, input_tokens: u64) -> u64 {
    if input_key != "input_tokens" {
        return input_tokens;
    }
    input_tokens
        .saturating_add(
            value
                .get("cache_read_input_tokens")
                .and_then(Value::as_u64)
                .unwrap_or(0),
        )
        .saturating_add(
            value
                .get("cache_creation_input_tokens")
                .and_then(Value::as_u64)
                .unwrap_or(0),
        )
}

/// Total prompt tokens including cache-served tokens. Anthropic upstreams
/// report cache reads and creation outside `input_tokens`, and the gateway
/// records the adjusted total as the cache input denominator; OpenAI and
/// Google upstreams already include cached tokens in their input count, so
/// their recorded total equals it. The `max` keeps a missing denominator from
/// erasing a known input count.
pub(crate) fn inclusive_input_tokens(input_tokens: u64, cache_input_tokens: u64) -> u64 {
    cache_input_tokens.max(input_tokens)
}

/// Prompt tokens that were not served from the cache. Adding the cache-read
/// subset back rebuilds [`inclusive_input_tokens`] exactly, so every client
/// protocol can report one consistent (uncached, cached) split of the total.
pub(crate) fn uncached_input_tokens(
    input_tokens: u64,
    cache_input_tokens: u64,
    cached_tokens: u64,
) -> u64 {
    inclusive_input_tokens(input_tokens, cache_input_tokens).saturating_sub(cached_tokens)
}

pub(crate) fn parse_usage(
    value: Option<&Value>,
    input_key: &str,
    output_key: &str,
) -> Option<Usage> {
    let v = value?;
    let input_tokens = v.get(input_key)?.as_u64()?;
    Some(Usage {
        input_tokens,
        output_tokens: v.get(output_key)?.as_u64()?,
        cached_tokens: parse_cached_input_tokens(v).unwrap_or(0),
        cost_micro_usd: v.get("cost").and_then(parse_cost_micro_usd),
        cache_input_tokens: cache_input_token_total(v, input_key, input_tokens),
    })
}

pub fn parse_cost_micro_usd(value: &Value) -> Option<i64> {
    let amount = value.as_f64()?;
    if !amount.is_finite() || amount < 0.0 {
        return None;
    }
    let micros = (amount * 1_000_000.0).round();
    if !micros.is_finite() || micros > i64::MAX as f64 {
        return None;
    }
    Some(micros as i64)
}
