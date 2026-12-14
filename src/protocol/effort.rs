//! Model-effort suffix handling, split from Responses metadata normalization.
//!
//! The suffix is a routing hint carried in the model name; reading it back
//! from an encoded body (effective effort) and writing it (apply model
//! effort) are per-protocol shapes owned here behind the codec registry.

use super::UpstreamProtocol;
use super::request_metadata::normalize_responses_effort;
use serde_json::{Value, json};

/// Effort levels that may appear as a model-name suffix.
const MODEL_EFFORT_SUFFIXES: &[&str] = &[
    "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra",
];

/// Splits a trailing effort suffix from a provider-prefixed model name.
pub(crate) fn split_model_effort_suffix(model: &str) -> Option<(&str, &str)> {
    let (base, suffix) = model.rsplit_once('-')?;
    if base.is_empty() {
        return None;
    }
    MODEL_EFFORT_SUFFIXES
        .iter()
        .any(|level| suffix.eq_ignore_ascii_case(level))
        .then_some((base, suffix))
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum EffectiveEffort {
    None,
    Minimal,
    Low,
    Medium,
    High,
    XHigh,
    Max,
}

impl EffectiveEffort {
    pub(crate) fn as_str(&self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Minimal => "minimal",
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
            Self::XHigh => "xhigh",
            Self::Max => "max",
        }
    }
}

/// Per-upstream-protocol effort body shapes.
pub(crate) trait EffortCodec: Sync {
    fn effective(&self, body: &Value) -> Option<EffectiveEffort>;
    fn apply(&self, object: &mut serde_json::Map<String, Value>, effort: &str);
}

struct ChatEffortCodec;
struct ResponsesEffortCodec;
struct MessagesEffortCodec;
struct GoogleEffortCodec;

impl EffortCodec for ChatEffortCodec {
    fn effective(&self, body: &Value) -> Option<EffectiveEffort> {
        body.get("reasoning_effort")
            .or_else(|| body.get("reasoning")?.get("effort"))?
            .as_str()
            .and_then(categorical_effort)
    }

    fn apply(&self, object: &mut serde_json::Map<String, Value>, effort: &str) {
        if !object.contains_key("reasoning_effort") && !object.contains_key("reasoning") {
            object.insert("reasoning_effort".to_owned(), json!(effort));
        }
    }
}

impl EffortCodec for ResponsesEffortCodec {
    fn effective(&self, body: &Value) -> Option<EffectiveEffort> {
        body.get("reasoning")?
            .get("effort")?
            .as_str()
            .and_then(categorical_effort)
    }

    fn apply(&self, object: &mut serde_json::Map<String, Value>, effort: &str) {
        match object.get_mut("reasoning") {
            Some(Value::Object(reasoning)) => {
                reasoning
                    .entry("effort".to_owned())
                    .or_insert_with(|| json!(effort));
            }
            Some(_) => {}
            None => {
                object.insert("reasoning".to_owned(), json!({"effort": effort}));
            }
        }
    }
}

impl EffortCodec for MessagesEffortCodec {
    fn effective(&self, body: &Value) -> Option<EffectiveEffort> {
        body.get("output_config")?
            .get("effort")?
            .as_str()
            .and_then(categorical_effort)
    }

    fn apply(&self, object: &mut serde_json::Map<String, Value>, effort: &str) {
        let effort = match effort {
            "none" | "minimal" => "low",
            level => level,
        };
        let config = object
            .entry("output_config".to_owned())
            .or_insert_with(|| json!({}));
        if let Some(config) = config.as_object_mut() {
            config
                .entry("effort".to_owned())
                .or_insert_with(|| json!(effort));
        }
    }
}

impl EffortCodec for GoogleEffortCodec {
    fn effective(&self, body: &Value) -> Option<EffectiveEffort> {
        let config = body.get("generationConfig")?.get("thinkingConfig")?;
        if config.get("thinkingBudget")?.as_u64()? == 0 {
            return Some(EffectiveEffort::None);
        }
        config
            .get("thinkingLevel")?
            .as_str()
            .and_then(categorical_effort)
    }

    fn apply(&self, object: &mut serde_json::Map<String, Value>, effort: &str) {
        if object
            .get("generationConfig")
            .and_then(|config| config.get("thinkingConfig"))
            .is_some()
        {
            return;
        }
        let thinking_config = match effort {
            "none" => json!({"thinkingBudget": 0}),
            "minimal" | "low" => json!({"thinkingLevel": "low"}),
            "medium" => json!({"thinkingLevel": "medium"}),
            _ => json!({"thinkingLevel": "high"}),
        };
        let generation_config = object
            .entry("generationConfig".to_owned())
            .or_insert_with(|| json!({}));
        if let Some(config) = generation_config.as_object_mut() {
            config.insert("thinkingConfig".to_owned(), thinking_config);
        }
    }
}

static EFFORT_CODECS: &[(UpstreamProtocol, &dyn EffortCodec)] = &[
    (UpstreamProtocol::ChatCompletions, &ChatEffortCodec),
    (UpstreamProtocol::Responses, &ResponsesEffortCodec),
    (UpstreamProtocol::Messages, &MessagesEffortCodec),
    (UpstreamProtocol::GoogleGenerateContent, &GoogleEffortCodec),
];

pub(crate) fn effort_codec(protocol: UpstreamProtocol) -> Option<&'static dyn EffortCodec> {
    EFFORT_CODECS
        .iter()
        .find(|(candidate, _)| *candidate == protocol)
        .map(|(_, codec)| *codec)
}

fn categorical_effort(categorical: &str) -> Option<EffectiveEffort> {
    match categorical.trim().to_ascii_lowercase().as_str() {
        "none" => Some(EffectiveEffort::None),
        "minimal" => Some(EffectiveEffort::Minimal),
        "low" => Some(EffectiveEffort::Low),
        "medium" => Some(EffectiveEffort::Medium),
        "high" => Some(EffectiveEffort::High),
        "xhigh" => Some(EffectiveEffort::XHigh),
        "max" => Some(EffectiveEffort::Max),
        _ => None,
    }
}

/// Extracts a categorical effort that is explicitly present in the provider-facing body.
/// Numeric budgets other than the protocol's explicit zero/disabled value do not
/// imply a categorical tier and are intentionally left unreported.
pub(crate) fn effective_effort(
    protocol: UpstreamProtocol,
    body: &Value,
) -> Option<EffectiveEffort> {
    effort_codec(protocol)?.effective(body)
}

pub(crate) fn apply_model_effort(
    protocol: UpstreamProtocol,
    body: &mut Value,
    effort: &str,
    model: &str,
) -> Result<(), String> {
    let effort = normalize_responses_effort(&Value::String(effort.to_owned()), "model", model)?;
    let Some(object) = body.as_object_mut() else {
        return Err("upstream request body is not an object".to_owned());
    };
    effort_codec(protocol)
        .ok_or_else(|| format!("effort codec is not registered for {protocol:?}"))?
        .apply(object, &effort);
    Ok(())
}
