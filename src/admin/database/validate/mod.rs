//! Backup payload validation split by table.

use super::*;
mod providers;
mod records;
mod routes;
mod validate_state;

use providers::{validate_provider, validate_provider_api_key, validate_provider_model};
use records::{
    validate_admin_auth, validate_api_key, validate_integration, validate_output_styles,
    validate_provider_usage_meter, validate_request_log,
};
use routes::{validate_route, validate_route_target};
use validate_state::ValidationState;

pub(crate) fn validate_backup_payload(
    payload: &BackupPayload,
    allow_private_provider_urls: bool,
    confirm_unlimited: bool,
) -> Result<RestoredRuntimeSettings, &'static str> {
    crate::infra::storage::validate_snapshot_entries(&payload.entries)
        .map_err(|_| "The backup contains invalid or unsupported LMDB records.")?;
    let request_log_dictionary =
        crate::infra::storage::request_log_dictionary_from_entries(&payload.entries);
    let mut state = ValidationState::default();
    for entry in &payload.entries {
        match entry.table {
            Table::AdminAuth => validate_admin_auth(&mut state, entry)?,
            Table::Providers => validate_provider(&mut state, entry, allow_private_provider_urls)?,
            Table::Routes => validate_route(&mut state, entry)?,
            Table::ApiKeys => validate_api_key(&mut state, entry)?,
            Table::ProviderApiKeys => validate_provider_api_key(&mut state, entry)?,
            Table::ProviderModels => validate_provider_model(&mut state, entry)?,
            Table::RouteTargets => validate_route_target(&mut state, entry)?,
            Table::RequestLogs => {
                validate_request_log(&mut state, entry, request_log_dictionary.as_deref())?
            }
            Table::ProviderUsageMeters => validate_provider_usage_meter(&mut state, entry)?,
            Table::OutputStyles => validate_output_styles(&mut state, entry)?,
            Table::Integrations => {
                validate_integration(&mut state, entry, allow_private_provider_urls)?
            }
            _ => {}
        }
    }
    for credential_id in &state.meter_credential_ids {
        if !state.provider_key_ids.contains(credential_id) {
            return Err(
                "A provider usage meter refers to a provider credential that is missing from the backup.",
            );
        }
    }
    for ordinals in state.route_target_ordinals.values() {
        let Some(max_ordinal) = ordinals.iter().copied().max() else {
            continue;
        };
        let expected_count = usize::try_from(max_ordinal)
            .ok()
            .and_then(|value| value.checked_add(1))
            .ok_or("The backup contains invalid route target ordinals.")?;
        if ordinals.len() != expected_count
            || !(0..=max_ordinal).all(|ordinal| ordinals.contains(&ordinal))
        {
            return Err("The backup contains a non-contiguous route target order.");
        }
    }
    for entry in &payload.entries {
        match entry.table {
            Table::ProviderApiKeys => {
                let record: Record = bincode::deserialize(&entry.value)
                    .map_err(|_| "A provider API key record in the backup is invalid.")?;
                if !state.providers.contains_key(
                    record
                        .text("provider_id")
                        .map_err(|_| "A provider API key record in the backup is invalid.")?,
                ) {
                    return Err(
                        "A provider API key refers to a provider that is missing from the backup.",
                    );
                }
            }
            Table::ProviderModels => {
                let record: Record = bincode::deserialize(&entry.value)
                    .map_err(|_| "A provider model record in the backup is invalid.")?;
                let provider_id = record
                    .text("provider_id")
                    .map_err(|_| "A provider model record in the backup is invalid.")?;
                let Some(provider) = state.providers.get(provider_id) else {
                    return Err(
                        "A provider model refers to a provider that is missing from the backup.",
                    );
                };
                if let Some(value) = record
                    .optional_text("upstream_protocol")
                    .map_err(|_| "A provider model record in the backup is invalid.")?
                {
                    let protocol = value
                    .parse::<crate::protocol::UpstreamProtocol>()
                    .map_err(|_| {
                        "A provider model record in the backup has an invalid upstream protocol."
                    })?;
                    let adapter_id = provider
                        .text("adapter_id")
                        .map_err(|_| "A provider record in the backup is invalid.")?;
                    if !provider_adapters::supports_upstream_protocol(adapter_id, protocol) {
                        return Err(
                            "A provider model uses an upstream protocol unsupported by its adapter.",
                        );
                    }
                }
                if record
                    .optional_text("openrouter_provider_routing")
                    .map_err(|_| "A provider model record in the backup is invalid.")?
                    .is_some()
                    && provider
                        .text("adapter_id")
                        .map_err(|_| "A provider record in the backup is invalid.")?
                        != crate::provider_adapters::OPENROUTER_ADAPTER_ID
                {
                    return Err(
                        "A provider model uses OpenRouter routing on a non-OpenRouter provider.",
                    );
                }
            }
            Table::RouteTargets => {
                let record: Record = bincode::deserialize(&entry.value)
                    .map_err(|_| "A route target record in the backup is invalid.")?;
                let route_id = record
                    .text("route_id")
                    .map_err(|_| "A route target record in the backup is invalid.")?;
                if !state.routes.contains(route_id) {
                    return Err(
                        "A route target refers to a provider or route that is missing from the backup.",
                    );
                }
                if let Some(combo_id) = record
                    .optional_text("combo_id")
                    .map_err(|_| "A route target record in the backup is invalid.")?
                {
                    if !state.routes.contains(combo_id) {
                        return Err(
                            "A route target refers to a combo that is missing from the backup.",
                        );
                    }
                    continue;
                }
                let provider_id = record
                    .text("provider_id")
                    .map_err(|_| "A route target record in the backup is invalid.")?;
                let model = record
                    .text("model")
                    .map_err(|_| "A route target record in the backup is invalid.")?;
                if !state.providers.contains_key(provider_id) {
                    return Err(
                        "A route target refers to a provider or route that is missing from the backup.",
                    );
                }
                let provider = state.providers.get(provider_id).ok_or(
                    "A route target refers to a provider or route that is missing from the backup.",
                )?;
                if let Some(value) = record
                    .optional_text("protocol")
                    .map_err(|_| "A route target record in the backup is invalid.")?
                {
                    let protocol = value.parse::<crate::protocol::UpstreamProtocol>().map_err(
                        |_| "The backup contains a route target with an invalid protocol.",
                    )?;
                    let adapter_id = provider
                        .text("adapter_id")
                        .map_err(|_| "A provider record in the backup is invalid.")?;
                    if !provider_adapters::supports_upstream_protocol(adapter_id, protocol) {
                        return Err(
                            "A route target uses an upstream protocol unsupported by its provider adapter.",
                        );
                    }
                    let supported: Vec<String> = serde_json::from_str(
                        provider
                            .text("supported_protocols")
                            .map_err(|_| "A provider record in the backup is invalid.")?,
                    )
                    .map_err(|_| "A provider has an invalid supported-protocol list.")?;
                    if !supported.iter().any(|value| value == protocol.as_str()) {
                        return Err(
                            "A route target uses an upstream protocol not enabled for its provider.",
                        );
                    }
                }
                if !state.models.contains(&format!("{provider_id}\0{model}"))
                    && !state.deleting_providers.contains(provider_id)
                {
                    return Err(
                        "A route target refers to a model that is missing from its provider.",
                    );
                }
            }
            _ => {}
        }
    }
    // Restoring a cyclic or too deeply nested reference graph would make every
    // request of the affected combos fail with no way to repair it from the
    // dashboard, so the same walk the save path uses validates the whole graph
    // before the backup replaces live data.
    super::combos::validate_stored_graph(&BackupComboGraph { nodes: state.combo_nodes }, &state.routes)
    .map_err(|_| {
        "The backup contains a circular, too deeply nested, or oversized combo reference graph."
    })?;
    super::proxies::validate_backup_proxy_entries(&payload.entries)?;
    for provider in state.providers.values() {
        if let Some(proxy_id) = provider
            .optional_text("proxy_id")
            .map_err(|_| "A provider record in the backup is invalid.")?
            && payload
                .entries
                .iter()
                .all(|entry| entry.table != Table::Proxies || entry.key != proxy_id)
        {
            return Err("A provider refers to a proxy that is missing from the backup.");
        }
    }
    for (provider_id, provider) in &state.providers {
        let adapter_id = provider
            .text("adapter_id")
            .map_err(|_| "A provider record in the backup is invalid.")?;
        let auth_type = provider
            .text("auth_type")
            .map_err(|_| "A provider record in the backup is invalid.")?;
        let base_url = provider
            .text("base_url")
            .map_err(|_| "A provider record in the backup is invalid.")?;
        let preferred_protocol = provider
            .text("preferred_protocol")
            .map_err(|_| "A provider record in the backup is invalid.")?;
        let supported_protocols: Vec<String> = serde_json::from_str(
            provider
                .text("supported_protocols")
                .map_err(|_| "A provider record in the backup is invalid.")?,
        )
        .map_err(|_| "A provider has an invalid supported-protocol list.")?;
        let preferred = preferred_protocol
            .parse::<crate::protocol::UpstreamProtocol>()
            .map_err(|_| "A provider has an invalid preferred upstream protocol.")?;
        if supported_protocols.is_empty()
            || supported_protocols.len() > 4
            || !supported_protocols
                .iter()
                .any(|value| value == preferred.as_str())
        {
            return Err("A provider has an invalid preferred or supported upstream protocol.");
        }
        let mut seen_protocols = std::collections::HashSet::new();
        for value in &supported_protocols {
            let protocol = value
                .parse::<crate::protocol::UpstreamProtocol>()
                .map_err(|_| "A provider has an invalid supported upstream protocol.")?;
            if !seen_protocols.insert(protocol.as_str())
                || !provider_adapters::supports_upstream_protocol(adapter_id, protocol)
            {
                return Err("A provider has a duplicate or adapter-unsupported upstream protocol.");
            }
        }
        provider_adapters::validate_adapter_config(
            adapter_id,
            auth_type,
            base_url,
            preferred_protocol,
            &supported_protocols,
            state
                .provider_usable_key_counts
                .get(provider_id)
                .copied()
                .unwrap_or(0)
                > 0,
        )
        .map_err(
            |_| "A provider in the backup has invalid adapter, credential, or protocol settings.",
        )?;
    }
    if !state.admin_auth_seen {
        return Err("The backup does not contain admin authentication state.");
    }
    let limits_record = payload
        .entries
        .iter()
        .find(|entry| entry.table == Table::GatewayResourceLimits && entry.key == "singleton")
        .map(|entry| {
            bincode::deserialize::<Record>(&entry.value)
                .map_err(|_| "The backup gateway limits are invalid.")
        })
        .transpose()?
        .ok_or("The backup does not contain gateway resource limits.")?;
    let gateway_resource_limits = crate::infra::db::gateway_limits_from_record(&limits_record)
        .map_err(|_| "The backup contains invalid gateway resource limits.")?;
    let settings_record = payload
        .entries
        .iter()
        .find(|entry| entry.table == Table::OperationalSettings && entry.key == "singleton")
        .map(|entry| {
            bincode::deserialize::<Record>(&entry.value)
                .map_err(|_| "The backup operational settings are invalid.")
        })
        .transpose()?
        .ok_or("The backup does not contain operational settings.")?;
    let operational_settings = crate::infra::db::operational_settings_from_record(&settings_record)
        .map_err(|_| "The backup contains invalid operational settings.")?;
    if (operational_settings.settings.gateway_max_in_flight == 0
        || gateway_resource_limits.provider_max_concurrency
            == crate::config::GatewayResourceLimits::UNLIMITED_PROVIDER_MAX_CONCURRENCY
        || gateway_resource_limits.sse_buffer_limit_bytes == 0
        || gateway_resource_limits.sse_frame_limit_bytes == 0
        || gateway_resource_limits.gateway_body_processing_concurrency == 0)
        && !confirm_unlimited
    {
        return Err(
            "This backup enables unlimited gateway or per-provider concurrency. Confirm the import warning before applying it.",
        );
    }
    if operational_settings.settings.needs_step_up() && !confirm_unlimited {
        return Err(
            "This backup contains operational settings that need reauthentication. Confirm the import warning before applying it.",
        );
    }
    Ok(RestoredRuntimeSettings {
        gateway_resource_limits,
        operational_settings,
        output_styles: state.output_styles,
        budget_alert_keys: state.budget_alert_keys,
    })
}
/// The combo reference graph of a backup, as read by the shared reference walk.
struct BackupComboGraph {
    nodes: HashMap<String, super::super::combos::ComboNode>,
}

impl super::super::combos::ComboStore for BackupComboGraph {
    fn combo_node(
        &self,
        combo_id: &str,
    ) -> Result<Option<super::super::combos::ComboNode>, crate::infra::storage::StorageError> {
        Ok(self.nodes.get(combo_id).cloned())
    }
}

/// Whether a text field of a nested combo target is absent or stored as null.
/// A reference target carries no provider data, and a value there would be
/// dropped by the writers that read the row as a reference.
fn null_text_field(record: &Record, name: &str) -> Result<bool, &'static str> {
    Ok(record
        .optional_text(name)
        .map_err(|_| "A route target record in the backup is invalid.")?
        .is_none())
}

/// Whether an integer field of a nested combo target is absent or stored as
/// null.
fn null_integer_field(record: &Record, name: &str) -> Result<bool, &'static str> {
    Ok(record
        .optional_integer(name)
        .map_err(|_| "A route target record in the backup is invalid.")?
        .is_none())
}

pub(crate) fn route_target_key_components(
    key: &str,
    route_id: &str,
) -> Result<(u32, u32), &'static str> {
    if route_id.is_empty()
        || route_id.len() > 128
        || route_id.bytes().any(|byte| byte.is_ascii_control())
    {
        return Err("The backup contains a route target with an invalid route ID.");
    }

    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut encoded_route_id = String::with_capacity(route_id.len().saturating_mul(2));
    for byte in route_id.bytes() {
        encoded_route_id.push(char::from(HEX[usize::from(byte >> 4)]));
        encoded_route_id.push(char::from(HEX[usize::from(byte & 0x0f)]));
    }
    let prefix = format!("r/{encoded_route_id}/");
    let suffix = key
        .strip_prefix(&prefix)
        .ok_or("The backup route target key does not match its route ID.")?;
    let (priority, ordinal) = suffix
        .split_once('/')
        .ok_or("The backup contains an invalid route target key.")?;
    if ordinal.contains('/') {
        return Err("The backup contains an invalid route target key.");
    }

    let priority_value = priority
        .parse::<u32>()
        .map_err(|_| "The backup contains an invalid route target key.")?;
    let ordinal_value = ordinal
        .parse::<u32>()
        .map_err(|_| "The backup contains an invalid route target key.")?;
    if priority != format!("{priority_value:010}")
        || ordinal != format!("{ordinal_value:010}")
        || usize::try_from(ordinal_value).map_or(true, |ordinal| {
            ordinal >= super::super::combos::MAX_ROUTE_TARGETS_PAGE
        })
    {
        return Err("The backup contains a non-canonical route target key.");
    }
    Ok((priority_value, ordinal_value))
}
