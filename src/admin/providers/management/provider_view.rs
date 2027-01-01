use crate::provider_adapters;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) enum ProxyBindingUpdate {
    #[default]
    Unchanged,
    Clear,
    Set(String),
}

impl<'de> serde::Deserialize<'de> for ProxyBindingUpdate {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        Ok(
            match <Option<String> as serde::Deserialize<'de>>::deserialize(deserializer)? {
                Some(value) => Self::Set(value),
                None => Self::Clear,
            },
        )
    }
}

#[derive(Debug, Serialize)]
pub(in crate::admin::providers) struct ProviderView {
    pub(in crate::admin::providers) id: String,
    pub(in crate::admin::providers) adapter_id: String,
    pub(in crate::admin::providers) capabilities: Option<provider_adapters::AdapterCapabilities>,
    pub(in crate::admin::providers) name: String,
    pub(in crate::admin::providers) base_url: String,
    pub(in crate::admin::providers) logo_url: Option<String>,
    pub(in crate::admin::providers) model_prefix: String,
    pub(in crate::admin::providers) enabled: bool,
    pub(in crate::admin::providers) auth_type: String,
    pub(in crate::admin::providers) auth_header: Option<String>,
    pub(in crate::admin::providers) custom_headers: Vec<String>,
    pub(in crate::admin::providers) has_api_key: bool,
    pub(in crate::admin::providers) api_key_count: i64,
    pub(in crate::admin::providers) invalid_api_key_count: i64,
    pub(in crate::admin::providers) model_count: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(in crate::admin::providers) local_rpm_target: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(in crate::admin::providers) proxy_id: Option<String>,
    pub(in crate::admin::providers) preferred_protocol: String,
    pub(in crate::admin::providers) supported_protocols: Vec<String>,
    pub(in crate::admin::providers) thinking_mode: String,
    pub(in crate::admin::providers) thinking_override: Option<String>,
    pub(in crate::admin::providers) key_strategy: String,
    pub(in crate::admin::providers) created_at: String,
    pub(in crate::admin::providers) updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct ProviderInput {
    #[serde(default)]
    pub id: String,
    pub name: String,
    pub base_url: String,
    #[serde(default)]
    pub logo_url: Option<String>,
    #[serde(default)]
    pub model_prefix: Option<String>,
    #[serde(default)]
    pub adapter_id: Option<String>,
    #[serde(default = "super::super::validation::yes")]
    pub enabled: bool,
    #[serde(default = "super::super::validation::no_auth")]
    pub auth_type: String,
    pub auth_header: Option<String>,
    #[serde(default)]
    pub custom_headers: Option<Vec<super::super::custom_headers::ProviderCustomHeaderInput>>,
    pub api_key: Option<String>,
    #[serde(default)]
    pub api_keys: Vec<String>,
    #[serde(default)]
    pub local_rpm_target: Option<u32>,
    /// Missing means unchanged for backward compatibility; null clears the binding.
    #[serde(default)]
    pub proxy_id: ProxyBindingUpdate,
    #[serde(default)]
    pub thinking_mode: Option<String>,
    #[serde(default)]
    pub thinking_override: Option<String>,
    #[serde(default)]
    pub key_strategy: Option<String>,
    #[serde(default = "super::super::validation::default_protocol")]
    pub preferred_protocol: String,
    #[serde(default = "super::super::validation::default_protocols")]
    pub supported_protocols: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProviderThinkingSettingsInput {
    pub mode: String,
    #[serde(default)]
    pub override_text: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ProviderKeyStrategyInput {
    pub(in crate::admin::providers) strategy: String,
}
