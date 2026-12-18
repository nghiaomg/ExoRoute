//! Shared accumulation state for backup validation. Each table validator
//! receives `&mut ValidationState` and records what the referential
//! (second-pass) checks need, so the per-table passes stay independent.

use super::*;
use std::collections::{HashMap, HashSet};

#[derive(Default)]
pub(super) struct ValidationState {
    pub(super) providers: HashMap<String, Record>,
    pub(super) routes: HashSet<String>,
    pub(super) api_keys: HashSet<String>,
    pub(super) provider_key_ids: HashSet<String>,
    pub(super) meter_credential_ids: HashSet<String>,
    pub(super) provider_usable_key_counts: HashMap<String, usize>,
    pub(super) models: HashSet<String>,
    pub(super) model_prefixes: HashSet<String>,
    pub(super) deleting_providers: HashSet<String>,
    pub(super) route_target_ordinals: HashMap<String, HashSet<u32>>,
    pub(super) combo_nodes: HashMap<String, super::super::combos::ComboNode>,
    pub(super) admin_auth_seen: bool,
    pub(super) output_styles: Option<OutputStylesSnapshot>,
    pub(super) webhook_seen: bool,
    /// Budget-alert marker keys present in the backup; restore drops them so
    /// a crafted backup cannot suppress budget alerts.
    pub(super) budget_alert_keys: HashSet<String>,
}
