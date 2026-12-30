//! Backup import of providers whose adapter is no longer registered. Such a
//! provider cannot serve requests, so the import leaves it out with the rows
//! only it owns. Route targets that pointed at it are dropped, and the
//! remaining targets of each affected route are renumbered in their original
//! order so the route still validates as contiguous.

use super::validate::route_target_key_components;
use super::*;
use crate::admin::combos::route_target_key;
use crate::infra::storage::{Record, Table};
use crate::provider_adapters;
use std::collections::{HashMap, HashSet};

const RETIRED_TARGET_KEY_ERROR: &str = "The backup contains an invalid route target key.";

/// Removes every provider whose adapter is not registered from `entries`,
/// together with its API keys, models, usage meters and route targets. Returns
/// how many providers were skipped.
pub(super) fn skip_unregistered_providers(
    entries: &mut Vec<SnapshotEntry>,
) -> Result<usize, &'static str> {
    let records: Vec<Option<Record>> = entries
        .iter()
        .map(|entry| match entry.table {
            Table::Providers
            | Table::ProviderApiKeys
            | Table::ProviderModels
            | Table::ProviderUsageMeters
            | Table::RouteTargets => bincode::deserialize::<Record>(&entry.value).ok(),
            _ => None,
        })
        .collect();
    let text =
        |index: usize, field: &str| -> Option<&str> { records[index].as_ref()?.text(field).ok() };
    let optional_text = |index: usize, field: &str| -> Option<&str> {
        records[index].as_ref()?.optional_text(field).ok().flatten()
    };

    let mut retired = HashSet::new();
    for (index, entry) in entries.iter().enumerate() {
        if entry.table == Table::Providers
            && text(index, "adapter_id")
                .is_some_and(|adapter| provider_adapters::capabilities(adapter).is_none())
        {
            retired.insert(entry.key.clone());
        }
    }
    if retired.is_empty() {
        return Ok(0);
    }

    let mut retired_keys = HashSet::new();
    for (index, entry) in entries.iter().enumerate() {
        if entry.table == Table::ProviderApiKeys
            && text(index, "provider_id").is_some_and(|id| retired.contains(id))
        {
            retired_keys.insert(entry.key.clone());
        }
    }

    let mut drop = vec![false; entries.len()];
    let mut touched_routes = HashSet::new();
    for (index, entry) in entries.iter().enumerate() {
        drop[index] = match entry.table {
            Table::Providers => retired.contains(&entry.key),
            Table::ProviderApiKeys => retired_keys.contains(&entry.key),
            Table::ProviderModels => {
                text(index, "provider_id").is_some_and(|id| retired.contains(id))
            }
            Table::ProviderUsageMeters => entry
                .key
                .rsplit_once('/')
                .is_some_and(|(credential_id, _)| retired_keys.contains(credential_id)),
            Table::RouteTargets => {
                let owned = optional_text(index, "combo_id").is_none()
                    && text(index, "provider_id").is_some_and(|id| retired.contains(id));
                if owned && let Some(route_id) = text(index, "route_id") {
                    touched_routes.insert(route_id.to_owned());
                }
                owned
            }
            _ => false,
        };
    }

    let mut targets_by_route: HashMap<String, Vec<(u32, u32, usize)>> = HashMap::new();
    for (index, entry) in entries.iter().enumerate() {
        if entry.table != Table::RouteTargets || drop[index] {
            continue;
        }
        let Some(route_id) = text(index, "route_id") else {
            continue;
        };
        if !touched_routes.contains(route_id) {
            continue;
        }
        let (priority, ordinal) = route_target_key_components(&entry.key, route_id)
            .map_err(|_| RETIRED_TARGET_KEY_ERROR)?;
        targets_by_route
            .entry(route_id.to_owned())
            .or_default()
            .push((ordinal, priority, index));
    }
    for (route_id, mut targets) in targets_by_route {
        targets.sort_unstable_by_key(|(ordinal, _, _)| *ordinal);
        for (new_ordinal, (_, priority, index)) in targets.into_iter().enumerate() {
            entries[index].key = route_target_key(&route_id, priority, new_ordinal)
                .map_err(|_| "The backup contains too many route targets.")?;
        }
    }

    let skipped = retired.len();
    let mut position = 0;
    entries.retain(|_| {
        let keep = !drop[position];
        position += 1;
        keep
    });
    Ok(skipped)
}
