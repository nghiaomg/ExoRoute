use super::validate_state::ValidationState;
use super::*;

pub(super) fn validate_provider(
    state: &mut ValidationState,
    entry: &SnapshotEntry,
    allow_private_provider_urls: bool,
) -> Result<(), &'static str> {
    let record: Record = bincode::deserialize(&entry.value)
        .map_err(|_| "A provider record in the backup is invalid.")?;
    let id = record
        .text("id")
        .map_err(|_| "A provider record in the backup is invalid.")?;
    if id != entry.key || id.is_empty() || id.len() > 256 {
        return Err("A provider record in the backup has an invalid ID.");
    }
    let adapter_id = record
        .text("adapter_id")
        .map_err(|_| "A provider record in the backup is invalid.")?;
    let local_rpm_target = record
        .optional_integer("local_rpm_target")
        .map_err(|_| "A provider record in the backup is invalid.")?;
    super::super::providers::stored_thinking_settings(&record)
        .map_err(|_| "A provider record has invalid thinking settings.")?;
    super::super::providers::stored_key_strategy(&record)
        .map_err(|_| "A provider record has an invalid key strategy.")?;
    let name = record
        .text("name")
        .map_err(|_| "A provider record in the backup is invalid.")?;
    let base_url = record
        .text("base_url")
        .map_err(|_| "A provider record in the backup is invalid.")?;
    let _ = record
        .text("auth_type")
        .map_err(|_| "A provider record in the backup is invalid.")?;
    let _ = record
        .text("preferred_protocol")
        .map_err(|_| "A provider record in the backup is invalid.")?;
    if crate::admin::providers::validate_provider_deletion_state(&record)
        .map_err(|_| "A provider record in the backup has invalid deletion state.")?
    {
        state.deleting_providers.insert(id.to_owned());
    }
    let _: Vec<String> = serde_json::from_str(
        record
            .text("supported_protocols")
            .map_err(|_| "A provider record in the backup is invalid.")?,
    )
    .map_err(|_| "A provider has an invalid supported-protocol list.")?;
    if name.trim().is_empty()
        || name.len() > 256
        || provider_adapters::capabilities(adapter_id).is_none()
    {
        return Err("A provider record has an invalid name or unregistered adapter.");
    }
    if let Some(target) = local_rpm_target {
        if target <= 0 || u32::try_from(target).is_err() {
            return Err("A provider record has an invalid local RPM target.");
        }
        if !provider_adapters::capabilities(adapter_id)
            .is_some_and(|capabilities| capabilities.local_quota_tracking)
        {
            return Err(
                "A provider record contains a local RPM target for an unsupported adapter.",
            );
        }
    }
    // Local-transport adapters pin their endpoint to a constant
    // scheme that the HTTP(S) egress policy would reject; the
    // send path re-checks the exact endpoint per request.
    if !provider_adapters::uses_local_transport(adapter_id) {
        egress::validate_provider_url(base_url, allow_private_provider_urls).map_err(
            |_| "A provider in the backup has a URL that is not allowed by this installation.",
        )?;
    }
    let prefix = super::super::providers::normalized_provider_model_prefix_for_adapter(
        record.optional_text("model_prefix").ok().flatten(),
        id,
        adapter_id,
    )
    .map_err(|_| "A provider in the backup has an invalid model prefix.")?;
    if !state.model_prefixes.insert(prefix) {
        return Err("The backup assigns the same model prefix to more than one provider.");
    }
    if state.providers.insert(id.to_owned(), record).is_some() {
        return Err("The backup contains duplicate provider IDs.");
    }
    Ok(())
}
pub(super) fn validate_provider_api_key(
    state: &mut ValidationState,
    entry: &SnapshotEntry,
) -> Result<(), &'static str> {
    let record: Record = bincode::deserialize(&entry.value)
        .map_err(|_| "A provider API key record in the backup is invalid.")?;
    let id = record
        .text("id")
        .map_err(|_| "A provider API key record in the backup is invalid.")?;
    let provider_id = record
        .text("provider_id")
        .map_err(|_| "A provider API key record in the backup is invalid.")?;
    if id != entry.key
        || id.is_empty()
        || id.len() > 256
        || record
            .bytes("secret")
            .map_err(|_| "A provider API key record in the backup is invalid.")?
            .is_empty()
        || record
            .bytes("secret")
            .map_err(|_| "A provider API key record in the backup is invalid.")?
            .len()
            > MAX_PROVIDER_KEYS_PER_BACKUP_RECORD
        || !state.provider_key_ids.insert(id.to_owned())
    {
        return Err("The backup contains an invalid or duplicate provider API key.");
    }
    let enabled = record
        .boolean("enabled")
        .map_err(|_| "A provider API key record in the backup is invalid.")?;
    let invalid = record
        .boolean("invalid")
        .map_err(|_| "A provider API key record in the backup is invalid.")?;
    let _ = record
        .text("name")
        .map_err(|_| "A provider API key record in the backup is invalid.")?;
    let _ = record
        .text("created_at")
        .map_err(|_| "A provider API key record in the backup is invalid.")?;
    if enabled && !invalid {
        let count = state
            .provider_usable_key_counts
            .entry(provider_id.to_owned())
            .or_default();
        *count = count
            .checked_add(1)
            .ok_or("The backup contains too many provider API keys.")?;
    }
    Ok(())
}
pub(super) fn validate_provider_model(
    state: &mut ValidationState,
    entry: &SnapshotEntry,
) -> Result<(), &'static str> {
    let record: Record = bincode::deserialize(&entry.value)
        .map_err(|_| "A provider model record in the backup is invalid.")?;
    let provider_id = record
        .text("provider_id")
        .map_err(|_| "A provider model record in the backup is invalid.")?;
    let model = record
        .text("model")
        .map_err(|_| "A provider model record in the backup is invalid.")?;
    if let Some(protocol) = record
        .optional_text("upstream_protocol")
        .map_err(|_| "A provider model record in the backup is invalid.")?
    {
        protocol
            .parse::<crate::protocol::UpstreamProtocol>()
            .map_err(
                |_| "A provider model record in the backup has an invalid upstream protocol.",
            )?;
    }
    if let Some(text) = record
        .optional_text("openrouter_provider_routing")
        .map_err(|_| "A provider model record in the backup is invalid.")?
    {
        crate::provider_adapters::OpenRouterProviderRouting::parse_stored(text).map_err(
            |_| "A provider model record in the backup has invalid OpenRouter provider routing.",
        )?;
    }
    // The source is parsed by the store that owns the field, so a
    // restored catalog can never carry an unknown source that the
    // import path would later refuse to read.
    crate::admin::providers::models_store::ProviderModelSource::from_record(&record)
        .map_err(|_| "A provider model record in the backup has an invalid source.")?;
    let expected_key = crate::infra::db::provider_model_key(provider_id, model)
        .map_err(|_| "A provider model record in the backup has an invalid key.")?;
    if entry.key != expected_key
        || model.trim().is_empty()
        || model.len() > 256
        || !state.models.insert(format!("{provider_id}\0{model}"))
    {
        return Err("The backup contains an invalid, duplicate, or mis-keyed provider model.");
    }
    Ok(())
}
