use super::*;
use crate::infra::db::stores::ProviderReadStore;
use crate::infra::storage::StorageError;
use crate::protocol::{Protocol, UpstreamProtocol};
pub(super) fn apply_path_id_for_update(
    path_id: &str,
    input: &mut ComboInput,
) -> Result<(), &'static str> {
    if !input.id.is_empty() && path_id != input.id {
        return Err("path id must match combo id");
    }
    input.id = path_id.to_owned();
    Ok(())
}

pub(super) async fn validate_saved_combo_models(
    state: &crate::state::AdminRuntime,
    input: &ComboInput,
) -> Result<(), (StatusCode, Json<Value>)> {
    let targets = input.targets.clone();
    let validation_error = state
        .db
        .read(move |transaction| {
            for target in &targets {
                // A nested combo reference stores no provider or model of its
                // own; the reference graph check owns that shape.
                if target
                    .combo_id
                    .as_deref()
                    .is_some_and(|combo_id| !combo_id.trim().is_empty())
                {
                    continue;
                }
                let key =
                    crate::infra::db::provider_model_key(&target.provider_id, target.model.trim())?;
                if transaction.provider_model_record_by_key(&key)?.is_none() {
                    return Ok(Some(
                        "target model is not saved for its provider; import provider models first",
                    ));
                }
                let Some(provider) = transaction.provider_record(&target.provider_id)? else {
                    return Ok(Some("target provider was not found"));
                };
                if let Some(value) = target.protocol.as_deref() {
                    let protocol = value.parse::<UpstreamProtocol>().map_err(|error| {
                        StorageError::Invalid(format!("combo target protocol is invalid: {error}"))
                    })?;
                    let adapter_id = provider.text("adapter_id")?;
                    if !crate::provider_adapters::supports_upstream_protocol(adapter_id, protocol) {
                        return Ok(Some(
                            "provider adapter does not support the selected target protocol",
                        ));
                    }
                    let supported: Vec<String> =
                        serde_json::from_str(provider.text("supported_protocols")?)
                            .map_err(|error| StorageError::Codec(error.to_string()))?;
                    if !supported.iter().any(|value| value == protocol.as_str()) {
                        return Ok(Some(
                            "provider does not declare support for the selected target protocol",
                        ));
                    }
                }
            }
            Ok(None)
        })
        .await
        .map_err(internal)?;
    if let Some(message) = validation_error {
        return Err(fail(StatusCode::BAD_REQUEST, message));
    }
    Ok(())
}

pub(super) fn validate_combo(
    input: &ComboInput,
    max_targets: Option<usize>,
) -> Result<(), (StatusCode, Json<Value>)> {
    if input
        .description
        .as_deref()
        .is_some_and(|value| !valid_description(value))
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "combo description must not exceed 200 characters or contain unsupported control characters",
        ));
    }
    if input.name.trim().is_empty() || input.name.len() > 256 {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "combo name is required and must not exceed 256 bytes",
        ));
    }
    if input.name.bytes().any(|byte| byte.is_ascii_control()) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "combo name contains unsupported control characters",
        ));
    }
    if input.id.len() > MAX_ROUTE_ID_BYTES {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "route ID must not exceed 128 bytes",
        ));
    }
    if input.id.bytes().any(|byte| byte.is_ascii_control()) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "route ID contains unsupported control characters",
        ));
    }
    // The gateway routes every strategy listed here (see apply_combo_routing);
    // the admin API must accept exactly the set it can route.
    if ![
        "priority",
        "round_robin",
        "weighted",
        "lowest_cost",
        "lowest_latency",
        "highest_quota",
    ]
    .contains(&input.strategy.trim())
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "strategy must be priority, round_robin, weighted, lowest_cost, lowest_latency or highest_quota",
        ));
    }
    if [input.quota_reserve_percent, input.quota_avoid_percent]
        .into_iter()
        .flatten()
        .any(|percent| !(1..=99).contains(&percent))
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "quota percentages must be between 1 and 99",
        ));
    }
    if input.targets.is_empty() {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "combo must have at least one target",
        ));
    }
    if input.targets.len() > MAX_ROUTE_TARGETS_PAGE
        || max_targets.is_some_and(|maximum| input.targets.len() > maximum)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "combo has more targets than the supported limit",
        ));
    }
    if input.accepted_protocols.is_empty() {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "combo must accept at least one protocol",
        ));
    }
    for protocol in &input.accepted_protocols {
        protocol
            .parse::<Protocol>()
            .map_err(|e| fail(StatusCode::BAD_REQUEST, e))?;
    }
    if input.enabled && !input.targets.iter().any(|target| target.enabled) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "combo has no enabled target; enable at least one target or disable the combo",
        ));
    }
    for target in &input.targets {
        // A target is either a provider target or a nested combo reference.
        let reference = target
            .combo_id
            .as_deref()
            .map(str::trim)
            .filter(|combo_id| !combo_id.is_empty());
        let provider_fields =
            !target.provider_id.trim().is_empty() || !target.model.trim().is_empty();
        if reference.is_some()
            && (provider_fields || target.protocol.is_some() || target.weight.is_some())
        {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "a target is either a provider target or a nested combo target, not both",
            ));
        }
        if let Some(combo_id) = reference {
            if combo_id.len() > MAX_ROUTE_ID_BYTES {
                return Err(fail(
                    StatusCode::BAD_REQUEST,
                    "nested combo ID must not exceed 128 bytes",
                ));
            }
            if combo_id.bytes().any(|byte| byte.is_ascii_control()) {
                return Err(fail(
                    StatusCode::BAD_REQUEST,
                    "nested combo ID contains unsupported control characters",
                ));
            }
            // The provider and model checks below do not apply: a nested combo
            // reference stores neither.
            continue;
        }
        if !provider_fields {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "each target needs a provider ID and model, or a nested combo ID",
            ));
        }
        if target.provider_id.trim().is_empty()
            || target.provider_id.len() > MAX_PROVIDER_ID_BYTES
            || target.model.trim().is_empty()
            || target.model.len() > MAX_MODEL_BYTES
        {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "each target needs a provider ID and model within the supported limits",
            ));
        }
        if let Some(protocol) = &target.protocol {
            protocol
                .parse::<UpstreamProtocol>()
                .map_err(|e| fail(StatusCode::BAD_REQUEST, e))?;
        }
        if let Some(weight) = target.weight
            && !(1..=1000).contains(&weight)
        {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "target weight must be between 1 and 1000",
            ));
        }
    }
    Ok(())
}

pub(crate) fn valid_description(value: &str) -> bool {
    value.chars().take(MAX_COMBO_DESCRIPTION_LENGTH + 1).count() <= MAX_COMBO_DESCRIPTION_LENGTH
        && !value
            .chars()
            .any(|ch| ch.is_control() && !matches!(ch, '\n' | '\r' | '\t'))
}
