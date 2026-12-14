use serde_json::Value;
use std::collections::HashSet;

const MAX_MODEL_ROWS: usize = 10_000;

// Known non-chat surfaces from the authenticated Antigravity catalog.
const ANTIGRAVITY_NON_CHAT_MODEL_IDS: &[&str] = &[
    "gemini-3-pro-image-preview",
    "gemini-3.1-flash-image",
    "gemini-3.1-flash-tts-preview",
    "gemini-2.5-flash-preview-tts",
    "tab_flash_lite_preview",
    "tab_jump_flash_lite_preview",
];

// Retired chat models that upstream may still report but must not be offered.
const ANTIGRAVITY_RETIRED_MODEL_IDS: &[&str] = &[
    "gemini-3-pro-preview",
    "gemini-3.1-pro",
    "gemini-3.6-flash-high",
    "gemini-3.6-flash-medium",
    "gemini-3.6-flash-low",
    "gemini-3-flash-agent",
    "gemini-3.5-flash",
    "gemini-3.5-flash-extra-low",
    "gemini-3.5-flash-low",
    "gemini-3.5-flash-high",
    "gemini-3.5-flash-medium",
    "gemini-3.5-flash-preview",
    "gemini-2.5-pro",
    "gemini-2.5-flash-thinking",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.5-computer-use-preview-10-2025",
    "gpt-oss-120b-medium",
    "gemini-3.7-flash",
    "gemini-3.7-flash-high",
    "gemini-3.7-flash-medium",
    "gemini-3.7-flash-low",
    "gemini-3.7-flash-tiered",
    "gemini-pro-agent",
    "gemini-3.1-pro-low",
    "gemini-3.1-flash-lite",
    "gemini-3.6-flash-tiered",
    "gemini-3.8-flash-tiered",
    "gemini-3-flash",
    "claude-opus-4-6-thinking",
    "claude-sonnet-4-6",
];

const ANTIGRAVITY_NON_CHAT_MODALITIES: &[&str] = &[
    "image",
    "imagen",
    "audio",
    "tts",
    "embedding",
    "embed",
    "video",
    "veo",
];

fn has_non_chat_modality_segment(lower_model: &str) -> bool {
    lower_model
        .split(['-', '_'])
        .any(|segment| ANTIGRAVITY_NON_CHAT_MODALITIES.contains(&segment))
}

fn has_tab_segment(lower_model: &str) -> bool {
    lower_model
        .split(['-', '_'])
        .any(|segment| segment == "tab")
}

pub(super) fn parse_model_list(value: &Value) -> Vec<String> {
    let mut models = Vec::new();
    let mut seen = HashSet::new();
    let container = value
        .get("models")
        .or_else(|| value.get("data"))
        .unwrap_or(value);
    if let Some(rows) = container.as_array() {
        for row in rows {
            if is_hidden_catalog_row(row) {
                continue;
            }
            if let Some(model) = discovered_model_id(row, None)
                && seen.insert(model.clone())
            {
                models.push(model);
            }
            if models.len() >= MAX_MODEL_ROWS {
                break;
            }
        }
    } else if let Some(object) = container.as_object() {
        for (id, row) in object {
            if is_hidden_catalog_row(row) {
                continue;
            }
            if let Some(model) = discovered_model_id(row, Some(id.as_str()))
                && seen.insert(model.clone())
            {
                models.push(model);
            }
            if models.len() >= MAX_MODEL_ROWS {
                break;
            }
        }
    }
    models
}

fn is_hidden_catalog_row(row: &Value) -> bool {
    const HIDDEN_FLAGS: &[&str] = &[
        "isInternal",
        "is_internal",
        "hidden",
        "disabled",
        "deprecated",
        "isDeprecated",
        "is_deprecated",
        "unsupported",
        "isUnsupported",
        "is_unsupported",
    ];
    if HIDDEN_FLAGS
        .iter()
        .any(|flag| row.get(*flag).and_then(Value::as_bool) == Some(true))
    {
        return true;
    }
    // Some catalogs encode lifecycle in a status/state string instead of a flag.
    matches!(
        row.get("status")
            .or_else(|| row.get("state"))
            .and_then(Value::as_str)
            .map(str::to_ascii_lowercase)
            .as_deref(),
        Some("deprecated" | "unsupported" | "disabled" | "retired")
    )
}

/// Redacted discovery-shape log: ids only, no tokens, quota payloads, or
/// request bodies. Used to confirm which path still serves placeholder slots.
pub(super) fn log_discovery_shape(value: &Value, base: &str, path: &str) {
    let container = value
        .get("models")
        .or_else(|| value.get("data"))
        .unwrap_or(value);
    let (total, sample) = if let Some(rows) = container.as_array() {
        let sample = rows
            .iter()
            .take(8)
            .filter_map(|row| raw_model_id(row, None).map(str::to_owned))
            .collect::<Vec<_>>();
        (rows.len(), sample)
    } else if let Some(object) = container.as_object() {
        let sample = object
            .keys()
            .take(8)
            .map(String::as_str)
            .map(str::to_owned)
            .collect::<Vec<_>>();
        (object.len(), sample)
    } else {
        (0, Vec::new())
    };
    tracing::debug!(
        antigravity_base = base,
        antigravity_path = path,
        catalog_entries = total,
        catalog_sample = ?sample,
        "Antigravity model discovery response shape"
    );
}

fn raw_model_id<'a>(value: &'a Value, fallback: Option<&'a str>) -> Option<&'a str> {
    value
        .as_str()
        .or_else(|| value.get("modelId").and_then(Value::as_str))
        .or_else(|| value.get("model_id").and_then(Value::as_str))
        .or_else(|| value.get("model").and_then(Value::as_str))
        .or_else(|| value.get("id").and_then(Value::as_str))
        .or_else(|| value.get("name").and_then(Value::as_str))
        .or(fallback)
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

pub(super) fn model_id(value: &Value, fallback: Option<&str>) -> Option<String> {
    raw_model_id(value, fallback).map(normalize_model_id)
}

fn discovered_model_id(value: &Value, fallback: Option<&str>) -> Option<String> {
    // Current upstream rows are often plain `{modelId, displayName}` entries
    // without quota metadata; requiring quotaInfo made discovery look empty and
    // triggered the stale bundled-list fallback. The id filter below still
    // rejects raw enum slots and placeholders.
    let raw = raw_model_id(value, fallback)?;
    let model = normalize_discovered_model_id(raw)?;
    if ANTIGRAVITY_RETIRED_MODEL_IDS.contains(&model.as_str())
        || !is_supported_chat_model_id(&model)
    {
        return None;
    }
    Some(model)
}

pub(crate) fn normalize_model_id(model: &str) -> String {
    let model = model.trim();
    let model = model
        .strip_prefix("antigravity/")
        .or_else(|| model.strip_prefix("ag/"))
        .unwrap_or(model);
    match model {
        "gemini-3.7-flash"
        | "gemini-3.7-flash-high"
        | "gemini-3.7-flash-medium"
        | "gemini-3.7-flash-low" => "gemini-3.7-flash-tiered".to_owned(),
        "gpt-oss-120b" => "gpt-oss-120b-medium".to_owned(),
        "gemini-3.1-pro-high" => "gemini-pro-agent".to_owned(),
        other => other.to_owned(),
    }
}

/// Discovery keeps the upstream id verbatim (after prefix trimming). The old
/// alias table renamed freshly published ids to retired names such as
/// `gpt-oss-120b-medium` or `gemini-3.7-flash-tiered`, which made new models
/// impossible to import and kept obsolete ones alive.
fn normalize_discovered_model_id(model: &str) -> Option<String> {
    let model = model
        .strip_prefix("antigravity/")
        .or_else(|| model.strip_prefix("ag/"))
        .unwrap_or(model)
        .trim();
    if model.is_empty() {
        return None;
    }
    // Uppercase `MODEL_*` enum slots carry no lowercase chat id; drop them
    // instead of guessing which new model they mean.
    if model
        .bytes()
        .any(|byte| byte.is_ascii_uppercase() || byte == b' ')
    {
        return None;
    }
    Some(model.to_owned())
}

fn is_supported_chat_model_id(model: &str) -> bool {
    if model.is_empty() || model.len() > 256 {
        return false;
    }
    if ANTIGRAVITY_NON_CHAT_MODEL_IDS.contains(&model) {
        return false;
    }
    // Retired ids stay rejected for discovery callers, which check the list
    // explicitly. The shared chat-shape predicate itself must not reject
    // them, or quota alias buckets (`gemini-3.7-flash-tiered`,
    // `gpt-oss-120b-medium`) vanish before aggregation.
    let lower = model.to_ascii_lowercase();
    if lower.starts_with("model_")
        || lower.contains("placeholder")
        || lower.contains("internal")
        || lower.contains("retired")
        || has_tab_segment(&lower)
    {
        return false;
    }
    !has_non_chat_modality_segment(&lower)
}

pub(super) fn is_supported_model(model: &str) -> bool {
    // The quota path normalizes through `normalize_model_id`, whose alias
    // targets (`gemini-3.7-flash-tiered`, `gpt-oss-120b-medium`,
    // `gemini-pro-agent`) are retired for DISCOVERY but are the live quota
    // buckets. Discovery applies the retired list separately via
    // `discovered_model_id`; here only chat-shape rules apply, so quota
    // aggregation keeps seeing its alias buckets.
    !ANTIGRAVITY_NON_CHAT_MODEL_IDS.contains(&model) && is_supported_chat_model_id(model)
}

/// Returns true for catalog rows that were already normalized and stored before
/// discovery learned to drop placeholders, retired, and non-chat surfaces.
/// Stored ids are validated with the request-time normalizer first so a row
/// such as `gemini-3.7-flash-high` keeps its live chat meaning.
pub(crate) fn is_stale_unsupported_model(model: &str) -> bool {
    let trimmed = model.trim();
    // Raw enum slots must never survive in a stored catalog, even the one
    // mapped id that discovery still accepts live.
    if trimmed
        .bytes()
        .any(|byte| byte.is_ascii_uppercase() || byte == b' ')
    {
        return true;
    }
    if ANTIGRAVITY_RETIRED_MODEL_IDS.contains(&trimmed) {
        return true;
    }
    let normalized = normalize_model_id(trimmed);
    let Some(renormalized) = normalize_discovered_model_id(&normalized) else {
        return true;
    };
    !is_supported_chat_model_id(&renormalized)
}
