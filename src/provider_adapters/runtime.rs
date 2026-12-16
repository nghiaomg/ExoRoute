//! Small registry-facing helpers that are not method passthroughs.
//!
//! The old free-function surface that merely looked up an adapter and
//! called one method (`resolve_oauth_request_auth`, `test_oauth_model`,
//! `wants_event_stream`, …) is gone (S-06): callers hold the
//! `&'static dyn ProviderAdapter` from [`super::adapter`] and call the
//! capability trait method directly. What remains here are the helpers
//! whose logic is genuinely registry- or preset-level rather than
//! per-adapter behaviour.

use super::presets;
use crate::protocol::UpstreamProtocol;

/// Whether `adapter_id` is a registered adapter that declares `protocol` as
/// a supported upstream protocol (preset capabilities, single source).
pub fn supports_upstream_protocol(adapter_id: &str, protocol: UpstreamProtocol) -> bool {
    super::adapter(adapter_id).is_some()
        && presets::supported_upstream_protocols(adapter_id).contains(&protocol.as_str())
}

/// The upstream protocol `adapter_id` routes `model` to, when it has a
/// per-model routing table and the model is in it. `None` means the row's
/// preferred protocol applies.
pub fn model_upstream_protocol(adapter_id: &str, model: &str) -> Option<UpstreamProtocol> {
    super::adapter(adapter_id)?
        .model_upstream_protocol(model)
        .filter(|protocol| supports_upstream_protocol(adapter_id, *protocol))
}

/// Validates one provider row's configuration against its adapter and
/// preset. Delegates to the adapter's `validate_config`.
pub fn validate_adapter_config(
    adapter_id: &str,
    auth_type: &str,
    base_url: &str,
    preferred_protocol: &str,
    supported_protocols: &[String],
    api_keys_present: bool,
) -> Result<(), &'static str> {
    let Some(adapter) = super::adapter(adapter_id) else {
        return Err("provider adapter is not registered");
    };
    let Some(preset) = presets::preset_for_adapter(adapter_id) else {
        return Err("provider adapter is not registered");
    };
    adapter.validate_config(
        preset,
        auth_type,
        base_url,
        preferred_protocol,
        supported_protocols,
        api_keys_present,
    )
}

/// The default auth type a new row for `adapter_id` should use.
pub fn default_auth_type(adapter_id: &str) -> Option<&'static str> {
    super::adapter(adapter_id)?;
    presets::preset_for_adapter(adapter_id).map(|preset| preset.default_auth_type)
}

/// Maps a legacy auth type from an old row to the adapter that owns it.
pub fn legacy_adapter_id(auth_type: &str) -> &'static str {
    if auth_type == "codex_oauth" {
        super::CODEX_ADAPTER_ID
    } else {
        super::GENERIC_ADAPTER_ID
    }
}

/// Whether the adapter's rows store OAuth account credentials and never API
/// keys (preset capabilities).
pub fn is_oauth_only_adapter(adapter_id: &str) -> bool {
    presets::capabilities(adapter_id)
        .is_some_and(|capabilities| capabilities.oauth_accounts && !capabilities.api_keys)
}

#[cfg(test)]
/// Whether any registered adapter declares `panel` in its preset registry.
/// Unknown panels are rejected at build time by `build.rs`; this is the
/// runtime mirror used by contract tests.
pub fn known_auth_panels() -> &'static [&'static str] {
    super::auth::panels::KNOWN_PANELS.as_slice()
}

#[cfg(test)]
/// Whether `panel` is a declared auth panel.
pub fn auth_panel_is_known(panel: &str) -> bool {
    super::auth::panels::is_known(panel)
}
