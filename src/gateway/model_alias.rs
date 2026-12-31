//! Provider-model alias resolution and OpenCode zero-config passthrough.
//!
//! Split from request preparation so the alias contract can evolve without
//! growing the request pipeline past the production file budget.

use super::request_preparation::Target;
use crate::infra::db::openrouter_routing::OpenRouterRouting;
use crate::infra::db::stores::{ProviderModelStore, ProviderReadStore};
use crate::{
    infra::db::fields::{provider_fields as pf, provider_model_fields as pmf},
    infra::storage::{ReadTxn, Record, StorageError},
    protocol::{self, UpstreamProtocol},
    provider_adapters,
};
use std::{
    collections::hash_map::DefaultHasher,
    hash::{Hash, Hasher},
};

const DEFAULT_WEIGHT: u32 = 100;

/// Live-published models on continuously updating providers are not in
/// `ProviderModels` until discovery syncs them. Those ids are plain names on
/// the same endpoint, so route them through the provider's stored adapter and
/// base URL instead of rejecting them. Antigravity publishes new Gemini and
/// Claude ids the same way OpenCode does.
fn catalog_passthrough_target(
    provider: &Record,
    model: &str,
) -> Result<Option<Target>, StorageError> {
    let adapter_id = provider.text(pf::ADAPTER_ID)?;
    // L-08/O-04: passthrough eligibility is a trait capability, not a
    // three-name string gate. OpenCode (per-model routing) and Antigravity
    // (account-scoped catalog) are the adapters that opt in.
    let passthrough = provider_adapters::adapter(adapter_id)
        .is_some_and(|adapter| adapter.allows_catalog_passthrough());
    if !passthrough {
        return Ok(None);
    }
    Ok(Some(Target {
        provider_id: provider.text(pf::ID)?.to_owned(),
        model: model.to_owned(),
        protocol: None,
        model_protocol: None,
        openrouter: None,
        enabled: true,
        effort: None,
    }))
}

pub(super) enum ProviderModelAliasResolution {
    NotFound,
    Found(Target),
}

pub(super) async fn resolve_provider_model_alias(
    db: &crate::infra::storage::Database,
    public_model: &str,
) -> Result<ProviderModelAliasResolution, StorageError> {
    let Some((prefix, model)) = public_model.split_once('/') else {
        return Ok(ProviderModelAliasResolution::NotFound);
    };
    if prefix.is_empty() || model.is_empty() {
        return Ok(ProviderModelAliasResolution::NotFound);
    }
    let model_prefix = prefix.to_ascii_lowercase();
    let model_name = model.to_owned();
    db.read(move |transaction| {
        let Some(provider_id) = transaction.provider_by_model_prefix(&model_prefix)? else {
            return Ok(ProviderModelAliasResolution::NotFound);
        };
        let Some(provider) = transaction.provider_record(&provider_id)? else {
            return Err(StorageError::Invalid(
                "provider prefix index points to a missing provider".to_owned(),
            ));
        };
        if !provider.boolean(pf::ENABLED)? {
            return Ok(ProviderModelAliasResolution::NotFound);
        }
        // An exact saved-model match wins over the effort-suffix reading, so a
        // provider that genuinely names a model `...-max` keeps resolving to
        // it. Only when nothing matches does `cx/gpt-6-luna-max` fall back to
        // the base model `gpt-6-luna` plus a `max` effort hint.
        if let Some(target) = provider_model_alias_target(transaction, &provider_id, &model_name)? {
            return Ok(ProviderModelAliasResolution::Found(target));
        }
        if let Some(target) = catalog_passthrough_target(&provider, &model_name)? {
            return Ok(ProviderModelAliasResolution::Found(target));
        }
        if let Some((base_model, effort)) = protocol::split_model_effort_suffix(&model_name)
            && let Some(mut target) =
                provider_model_alias_target(transaction, &provider_id, base_model)?
        {
            target.effort = Some(effort.to_ascii_lowercase());
            return Ok(ProviderModelAliasResolution::Found(target));
        }
        Ok(ProviderModelAliasResolution::NotFound)
    })
    .await
}

/// Resolves one saved provider model name to its dispatch target, or `None`
/// when the provider has no such model.
fn provider_model_alias_target(
    transaction: &ReadTxn<'_, '_>,
    provider_id: &str,
    model_name: &str,
) -> Result<Option<Target>, StorageError> {
    let Some(saved_model) = transaction.provider_model_by_name(provider_id, model_name)? else {
        return Ok(None);
    };
    if saved_model != model_name {
        return Ok(None);
    }
    let model_record = transaction
        .provider_model_record(provider_id, model_name)?
        .ok_or_else(|| {
            StorageError::Invalid(
                "provider model index points to a missing model record".to_owned(),
            )
        })?;
    let model_protocol = model_record
        .optional_text(pmf::UPSTREAM_PROTOCOL)?
        .map(|value| {
            value.parse::<UpstreamProtocol>().map_err(|error| {
                StorageError::Invalid(format!("saved provider model protocol is invalid: {error}"))
            })
        })
        .transpose()?;
    Ok(Some(Target {
        provider_id: provider_id.to_owned(),
        model: saved_model,
        protocol: None,
        model_protocol,
        openrouter: OpenRouterRouting::from_record(&model_record)?,
        enabled: true,
        effort: None,
    }))
}

pub(super) fn routing_key(provider_id: &str, model: &str) -> String {
    format!("{provider_id}\u{0}{model}")
}

fn target_key(target: &Target) -> String {
    routing_key(&target.provider_id, &target.model)
}

/// Exponential-race scoring: one stable sample per (request, target) gives a
/// deterministic weighted choice without mutable round-robin state.
fn weighted_score(request_id: &str, key: &str, weight: u32) -> f64 {
    let mut hasher = DefaultHasher::new();
    request_id.hash(&mut hasher);
    key.hash(&mut hasher);
    let unit = ((hasher.finish() >> 11) as f64 / (1_u64 << 53) as f64).max(f64::MIN_POSITIVE);
    -unit.ln() / f64::from(weight.max(1))
}

fn configured_cost(
    state: &crate::state::GatewayRuntime,
    provider_id: &str,
    model: &str,
) -> Option<f64> {
    // Price belongs to the provider target, not the model in the abstract:
    // two providers serving the same model may price it differently.
    let snapshot = state.providers_yaml_snapshot();
    crate::config::provider_catalog::find_model_override(&snapshot, provider_id, provider_id, model)
        .and_then(|config| config.pricing)
        .map(|pricing| {
            pricing.input_per_million.unwrap_or(0.0) + pricing.output_per_million.unwrap_or(0.0)
        })
}

/// Applies the stored combo strategy to already-filtered targets. `priority`
/// and `round_robin` are unchanged (the preparation stage owns their order).
/// `weighted` is deterministic for a given request id; the other strategies
/// read an in-memory signal (`quota` is filled only for `highest_quota`).
pub(super) fn apply_combo_routing(
    state: &crate::state::GatewayRuntime,
    strategy: &str,
    weights: &std::collections::HashMap<String, u32>,
    targets: &mut [Target],
    request_id: &str,
    quota: &std::collections::HashMap<String, crate::state::ProviderQuotaSummary>,
) -> Result<(), StorageError> {
    if targets.len() < 2 {
        return Ok(());
    }
    let strategy = strategy.to_owned();
    match strategy.as_str() {
        "weighted" => {
            // Key the score by target position as well as provider/model so
            // duplicate rows for the same provider+model do not collapse
            // into one identical score and pile up at the head.
            let scored: Vec<(usize, f64)> = targets
                .iter()
                .enumerate()
                .map(|(index, target)| {
                    let key = format!("{}#{index}", target_key(target));
                    let weight = weights
                        .get(&target_key(target))
                        .copied()
                        .unwrap_or(DEFAULT_WEIGHT);
                    (index, weighted_score(request_id, &key, weight))
                })
                .collect();
            let mut order: Vec<usize> = (0..targets.len()).collect();
            order.sort_by(|&a, &b| scored[a].1.total_cmp(&scored[b].1).then_with(|| a.cmp(&b)));
            // Stable sort by precomputed score; equal scores keep configured order.
            let score_by_index: std::collections::HashMap<usize, f64> =
                scored.into_iter().collect();
            let mut decorated: Vec<(usize, Target)> = targets
                .iter()
                .enumerate()
                .map(|(index, target)| (index, target.clone()))
                .collect();
            decorated.sort_by(|a, b| {
                score_by_index[&a.0]
                    .total_cmp(&score_by_index[&b.0])
                    .then_with(|| a.0.cmp(&b.0))
            });
            for (slot, (_, target)) in targets.iter_mut().zip(decorated) {
                *slot = target;
            }
        }
        "lowest_cost" => {
            // Unknown price sorts after every priced target (stable), so an
            // unpriced target never ties or beats a priced one by accident.
            targets.sort_by(|a, b| {
                match (
                    configured_cost(state, &a.provider_id, &a.model),
                    configured_cost(state, &b.provider_id, &b.model),
                ) {
                    (Some(a_cost), Some(b_cost)) => a_cost.total_cmp(&b_cost),
                    (Some(_), None) => std::cmp::Ordering::Less,
                    (None, Some(_)) => std::cmp::Ordering::Greater,
                    (None, None) => std::cmp::Ordering::Equal,
                }
            });
        }
        "lowest_latency" => {
            // No EWMA sample yet (e.g. right after a restart): keep configured
            // priority order among unknown targets instead of pretending a
            // measurement exists; known samples still sort by latency.
            targets.sort_by(|a, b| {
                match (
                    state.routing_latency(&target_key(a)),
                    state.routing_latency(&target_key(b)),
                ) {
                    (Some(a_latency), Some(b_latency)) => a_latency.total_cmp(&b_latency),
                    (Some(_), None) => std::cmp::Ordering::Less,
                    (None, Some(_)) => std::cmp::Ordering::Greater,
                    (None, None) => std::cmp::Ordering::Equal,
                }
            });
        }
        "highest_quota" => order_by_quota(targets, quota),
        _ => {}
    }
    Ok(())
}

/// Orders targets by their provider's best fresh quota headroom, most headroom
/// first. Targets without a fresh snapshot keep their configured order after
/// every known target, as unknown latency samples do.
fn order_by_quota(
    targets: &mut [Target],
    quota: &std::collections::HashMap<String, crate::state::ProviderQuotaSummary>,
) {
    let headroom = |target: &Target| {
        quota
            .get(&target.provider_id)
            .and_then(|summary| summary.best_headroom_percent)
    };
    targets.sort_by(|a, b| match (headroom(a), headroom(b)) {
        (Some(a_headroom), Some(b_headroom)) => b_headroom.total_cmp(&a_headroom),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => std::cmp::Ordering::Equal,
    });
}

#[cfg(test)]
mod routing_tests {
    use super::*;

    #[test]
    fn highest_quota_puts_known_headroom_first_and_keeps_unknown_in_configured_order() {
        use crate::state::ProviderQuotaSummary;
        let mut targets = vec![
            target("unknown-a", "m"),
            target("exhausted", "m"),
            target("unknown-b", "m"),
            target("roomy", "m"),
            target("tight", "m"),
            target("uncapped-only", "m"),
        ];
        let summary = |headroom| ProviderQuotaSummary {
            known_keys: 1,
            best_headroom_percent: headroom,
            ..ProviderQuotaSummary::default()
        };
        let quota = std::collections::HashMap::from([
            ("exhausted".to_owned(), summary(Some(0.0))),
            ("roomy".to_owned(), summary(Some(80.0))),
            ("tight".to_owned(), summary(Some(12.5))),
            ("uncapped-only".to_owned(), summary(None)),
        ]);
        order_by_quota(&mut targets, &quota);
        let order: Vec<&str> = targets.iter().map(|t| t.provider_id.as_str()).collect();
        assert_eq!(
            order,
            [
                "roomy",
                "tight",
                "exhausted",
                "unknown-a",
                "unknown-b",
                "uncapped-only",
            ]
        );
    }

    fn target(provider_id: &str, model: &str) -> Target {
        Target {
            provider_id: provider_id.to_owned(),
            model: model.to_owned(),
            protocol: None,
            model_protocol: None,
            openrouter: None,
            enabled: true,
            effort: None,
        }
    }

    #[test]
    fn weighted_scores_are_stable_and_scale_with_weight() {
        let first = weighted_score("request-1", "p/m", DEFAULT_WEIGHT);
        assert_eq!(first, weighted_score("request-1", "p/m", DEFAULT_WEIGHT));
        assert!(weighted_score("request-1", "p/m", 500) < first);
    }

    #[test]
    fn target_key_separates_provider_and_model() {
        assert_eq!(target_key(&target("p", "m")), "p\u{0}m");
    }
}
