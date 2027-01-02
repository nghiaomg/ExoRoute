//! Request and response shapes for combos.

use super::*;

fn yes() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::admin) struct ComboBatchImportInput {
    #[serde(default)]
    pub idempotency_key: Option<String>,
    pub combos: Vec<ComboInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::admin) struct ComboTargetInput {
    #[serde(default)]
    pub provider_id: String,
    #[serde(default)]
    pub model: String,
    /// Set for a nested combo target, which stores no provider of its own.
    pub combo_id: Option<String>,
    pub protocol: Option<String>,
    #[serde(default)]
    pub priority: u32,
    #[serde(default = "yes")]
    pub enabled: bool,
    pub weight: Option<u32>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::admin) struct ComboInput {
    #[serde(default)]
    pub id: String,
    /// Optimistic-concurrency token for full-replace updates: the
    /// `updated_at` the client last saw. Absent on create/toggle.
    #[serde(default)]
    pub expected_updated_at: Option<String>,
    /// Idempotency key for create: a retry with the same key and payload
    /// returns the existing combo instead of colliding on the slug id.
    #[serde(default)]
    pub idempotency_key: Option<String>,
    pub name: String,
    pub description: Option<String>,
    #[serde(default = "priority")]
    pub strategy: String,
    #[serde(default = "all_protocols")]
    pub accepted_protocols: Vec<String>,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub retry_until_success: bool,
    #[serde(default)]
    pub quota_reserve_percent: Option<u8>,
    #[serde(default)]
    pub quota_avoid_percent: Option<u8>,
    #[serde(default)]
    pub quota_prefer_reset: bool,
    #[serde(default)]
    pub targets: Vec<ComboTargetInput>,
}

#[derive(Debug, Default, Deserialize)]
pub(in crate::admin) struct ComboProviderOptionsQuery {
    pub(in crate::admin) cursor: Option<String>,
}

#[derive(Debug, Serialize)]
pub(super) struct ComboProviderOption {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) adapter_id: String,
    pub(super) supported_upstream_protocols: Vec<&'static str>,
    pub(super) enabled: bool,
}

fn priority() -> String {
    "priority".to_owned()
}

pub(super) fn all_protocols() -> Vec<String> {
    vec![
        "chat_completions".into(),
        "responses".into(),
        "messages".into(),
    ]
}

#[derive(Debug, Serialize)]
pub(super) struct ComboView {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) description: Option<String>,
    pub(super) created_at: Option<String>,
    pub(super) strategy: String,
    pub(super) accepted_protocols: Vec<String>,
    pub(super) enabled: bool,
    pub(super) retry_until_success: bool,
    pub(super) quota_reserve_percent: Option<u8>,
    pub(super) quota_avoid_percent: Option<u8>,
    pub(super) quota_prefer_reset: bool,
    /// Last-write timestamp; clients echo it back as `expected_updated_at`.
    pub(super) updated_at: String,
    pub(super) targets: Vec<ComboTargetInput>,
}

#[derive(Debug, Default, Deserialize)]
pub(in crate::admin) struct ComboListQuery {
    pub(in crate::admin) cursor: Option<String>,
    pub(in crate::admin) limit: Option<usize>,
}

/// Partial update for the card toggle: only `enabled` may change here.
/// A full ComboInput would force callers to resend every field, and a
/// missing field silently widened protocols or dropped target overrides.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::admin) struct ComboEnabledInput {
    pub enabled: bool,
    #[serde(default)]
    pub expected_updated_at: Option<String>,
}
