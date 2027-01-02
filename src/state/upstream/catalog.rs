//! Provider catalog surface of `AppState`: YAML overlay snapshots, preset
//! snapshots, per-model pricing overlays, and validated reload. Moved out
//! of `state/mod.rs` along the catalog boundary; these methods only read
//! or swap the two catalog snapshots owned by `AdminRuntime`.

use super::{AppState, ProviderCatalogError, ReloadSummary};
#[cfg(test)]
use crate::config::provider_catalog::ModelLimitsConfig;
use crate::config::provider_catalog::{ModelPricingConfig, ProvidersYamlConfig};
use crate::provider_adapters::ProviderPresetCatalog;
impl AppState {
    fn model_override(
        &self,
        provider_id: &str,
        adapter_id: &str,
        model_id: &str,
    ) -> Option<crate::config::provider_catalog::ModelOverrideConfig> {
        let catalog = self
            .admin
            .provider_catalog
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        crate::config::provider_catalog::find_model_override(
            &catalog,
            provider_id,
            adapter_id,
            model_id,
        )
    }

    /// Per-model price overlay, validated at load time. Upstream-reported cost
    /// always takes precedence over this fallback in the gateway.
    pub fn resolve_model_pricing(
        &self,
        provider_id: &str,
        adapter_id: &str,
        model_id: &str,
    ) -> Option<ModelPricingConfig> {
        self.model_override(provider_id, adapter_id, model_id)
            .and_then(|override_config| override_config.pricing)
    }

    /// Per-model limit overlay, validated at load time.
    #[cfg(test)]
    pub fn resolve_model_limits(
        &self,
        provider_id: &str,
        adapter_id: &str,
        model_id: &str,
    ) -> Option<ModelLimitsConfig> {
        self.model_override(provider_id, adapter_id, model_id)
            .and_then(|override_config| override_config.limits)
    }

    /// Validated YAML overlay snapshot, used by background sync to honor
    /// explicit `remove_models` and `model_overrides`.
    pub fn providers_yaml_snapshot(&self) -> ProvidersYamlConfig {
        self.admin
            .provider_catalog
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    /// Live snapshot of built-in presets with the validated YAML overlay applied.
    pub fn provider_presets_snapshot(&self) -> ProviderPresetCatalog {
        self.admin
            .provider_presets
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    /// Default models for a newly created provider, including user overrides.
    pub fn provider_presets_default_models(&self, id: &str, adapter_id: &str) -> Vec<String> {
        self.admin
            .provider_presets_snapshot()
            .all()
            .iter()
            .find(|preset| preset.id == id || preset.adapter_id == adapter_id)
            .map(|preset| preset.default_models.clone())
            .unwrap_or_default()
    }

    /// Reloads and validates the YAML catalog, swapping the live snapshot only
    /// on success so a malformed edit cannot change runtime state.
    pub fn reload_provider_presets(&self) -> Result<ReloadSummary, ProviderCatalogError> {
        let next =
            crate::config::provider_catalog::load_providers_yaml(&self.admin.providers_yaml_path)?;
        let overlaid = build_preset_catalog(&next);
        let summary = ReloadSummary {
            reloaded: true,
            provider_count: overlaid.all().len(),
            overlaid_providers: next.overlaid_provider_ids(),
        };
        {
            let mut presets = self
                .admin
                .provider_presets
                .write()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            *presets = overlaid;
        }
        {
            let mut catalog = self
                .admin
                .provider_catalog
                .write()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            *catalog = next;
        }
        Ok(summary)
    }

    /// Atomically replaces the live overlay with a freshly validated YAML file.
    /// Invalid files leave the current snapshot active.
    #[cfg(test)]
    pub fn reload_provider_catalog(
        &self,
    ) -> Result<ProvidersYamlConfig, crate::config::provider_catalog::ProviderCatalogError> {
        self.reload_provider_presets()?;
        Ok(self
            .admin
            .provider_catalog
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone())
    }
}

pub(in crate::state) fn build_preset_catalog(
    config: &ProvidersYamlConfig,
) -> ProviderPresetCatalog {
    ProviderPresetCatalog::built_in().with_model_overlay(|id, adapter_id, base_models| {
        config
            .overlay_for(id, adapter_id)
            .map(|overlay| {
                crate::config::provider_catalog::merge_provider_models(base_models, Some(overlay))
            })
            .unwrap_or_else(|| base_models.to_vec())
    })
}
