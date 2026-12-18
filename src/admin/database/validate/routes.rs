use super::validate_state::ValidationState;
use super::*;

pub(super) fn validate_route(
    state: &mut ValidationState,
    entry: &SnapshotEntry,
) -> Result<(), &'static str> {
    let record: Record = bincode::deserialize(&entry.value)
        .map_err(|_| "A route record in the backup is invalid.")?;
    let id = record
        .text("id")
        .map_err(|_| "A route record in the backup is invalid.")?;
    if id != entry.key || id.is_empty() || !state.routes.insert(id.to_owned()) {
        return Err("The backup contains an invalid or duplicate route ID.");
    }
    state.combo_nodes.entry(id.to_owned()).or_default().enabled = record
        .boolean("enabled")
        .map_err(|_| "A route record in the backup is invalid.")?;
    record
        .route_retry_until_success()
        .map_err(|_| "A route record in the backup is invalid.")?;
    // A restored combo must be routable as written: an unknown strategy would
    // silently degrade to priority order at the gateway, and an unparsable or
    // empty protocol list would make the combo unreachable with no signal.
    // Reject both here, matching what the save path accepts.
    let strategy = record
        .text("strategy")
        .map_err(|_| "A route record in the backup is invalid.")?;
    if !matches!(
        strategy.trim(),
        "priority" | "round_robin" | "weighted" | "lowest_cost" | "lowest_latency"
    ) {
        return Err("The backup contains a route with an unknown strategy.");
    }
    let accepted: Vec<String> = serde_json::from_str(
        record
            .text("accepted_protocols")
            .map_err(|_| "A route record in the backup is invalid.")?,
    )
    .map_err(|_| "A route record in the backup has an invalid protocol list.")?;
    if accepted.is_empty()
        || accepted
            .iter()
            .any(|value| value.parse::<crate::protocol::Protocol>().is_err())
    {
        return Err("The backup contains a route with an invalid protocol list.");
    }
    let name = record
        .text("name")
        .map_err(|_| "A route record in the backup is invalid.")?;
    if name.trim().is_empty()
        || name.len() > 256
        || name.bytes().any(|byte| byte.is_ascii_control())
    {
        return Err("The backup contains a route with an invalid name.");
    }
    Ok(())
}
pub(super) fn validate_route_target(
    state: &mut ValidationState,
    entry: &SnapshotEntry,
) -> Result<(), &'static str> {
    let record: Record = bincode::deserialize(&entry.value)
        .map_err(|_| "A route target record in the backup is invalid.")?;
    let route_id = record
        .text("route_id")
        .map_err(|_| "A route target record in the backup is invalid.")?;
    // A target is either a provider target or a nested combo
    // reference, and the two are told apart by whether `combo_id` is
    // present. A row carrying both shapes would be ambiguous, so it
    // is rejected instead of being read one way on restore.
    let nested_combo = record
        .optional_text("combo_id")
        .map_err(|_| "A route target record in the backup is invalid.")?;
    if let Some(combo_id) = nested_combo {
        if combo_id.trim().is_empty()
            || combo_id.len() > super::super::combos::MAX_ROUTE_ID_BYTES
            || combo_id.bytes().any(|byte| byte.is_ascii_control())
            || !null_text_field(&record, "provider_id")?
            || !null_text_field(&record, "model")?
            || !null_text_field(&record, "protocol")?
            || !null_integer_field(&record, "weight")?
        {
            return Err("The backup contains an invalid nested combo target.");
        }
    } else {
        let _ = record
            .text("provider_id")
            .map_err(|_| "A route target record in the backup is invalid.")?;
        let model = record
            .text("model")
            .map_err(|_| "A route target record in the backup is invalid.")?;
        if model.trim().is_empty() || model.len() > 256 || model != model.trim() {
            return Err("The backup contains a route target with an invalid model.");
        }
        if let Some(protocol) = record
            .optional_text("protocol")
            .map_err(|_| "A route target record in the backup is invalid.")?
        {
            protocol
                .parse::<crate::protocol::UpstreamProtocol>()
                .map_err(|_| "The backup contains a route target with an invalid protocol.")?;
        }
    }
    let priority = record
        .integer("priority")
        .map_err(|_| "A route target record in the backup is invalid.")?;
    let priority = u32::try_from(priority)
        .map_err(|_| "The backup contains a route target with an invalid priority.")?;
    let weight = record
        .optional_integer("weight")
        .map_err(|_| "A route target record in the backup is invalid.")?;
    if weight.is_some_and(|value| u32::try_from(value).is_err()) {
        return Err("The backup contains a route target with an invalid weight.");
    }
    let enabled = record
        .boolean("enabled")
        .map_err(|_| "A route target record in the backup is invalid.")?;
    let (key_priority, ordinal) = route_target_key_components(&entry.key, route_id)?;
    if key_priority != priority {
        return Err("The backup route target key does not match its priority.");
    }
    if !state
        .route_target_ordinals
        .entry(route_id.to_owned())
        .or_default()
        .insert(ordinal)
    {
        return Err("The backup contains duplicate route target ordinals.");
    }
    if enabled {
        let node = state.combo_nodes.entry(route_id.to_owned()).or_default();
        match nested_combo {
            Some(combo_id) => node.references.push(combo_id.to_owned()),
            None => node.provider_targets += 1,
        }
    }
    Ok(())
}
