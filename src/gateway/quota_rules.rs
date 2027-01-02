//! Per-combo rules that reorder or narrow targets by provider quota headroom.
//! Providers without a fresh reading are never treated as low.

use super::request_preparation::Target;
use crate::infra::db::route_plan::QuotaRules;
use crate::state::ProviderQuotaSummary;
use std::collections::HashMap;

/// A reset this close makes unused quota worth spending first.
const RESET_SOON_SECONDS: i64 = 2 * 3600;

/// Applies the rules after the combo strategy has ordered the targets. Returns
/// false when the reserve leaves a non-priority key no target at all.
pub(super) fn apply_quota_rules(
    targets: &mut Vec<Target>,
    rules: QuotaRules,
    priority_key: bool,
    summaries: &HashMap<String, ProviderQuotaSummary>,
    now_unix_seconds: i64,
) -> bool {
    let headroom = |target: &Target| {
        summaries
            .get(&target.provider_id)
            .and_then(|summary| summary.best_headroom_percent)
    };
    let at_or_below = |target: &Target, percent: u8| {
        headroom(target).is_some_and(|headroom| headroom <= f64::from(percent))
    };
    if let Some(reserve) = rules.reserve_percent.filter(|_| !priority_key) {
        targets.retain(|target| !at_or_below(target, reserve));
        if targets.is_empty() {
            return false;
        }
    }
    let avoided = |target: &Target| {
        rules
            .avoid_percent
            .is_some_and(|percent| at_or_below(target, percent))
    };
    // 0: quota about to reset (soonest first), 1: unchanged order, 2: avoided.
    let rank = |target: &Target| -> (u8, i64) {
        if avoided(target) {
            return (2, 0);
        }
        let soon = summaries
            .get(&target.provider_id)
            .filter(|_| rules.prefer_reset && headroom(target).is_some_and(|value| value > 0.0))
            .and_then(|summary| summary.next_reset_at)
            .filter(|reset| (1..=RESET_SOON_SECONDS).contains(&(reset - now_unix_seconds)));
        soon.map_or((1, 0), |reset| (0, reset))
    };
    targets.sort_by_cached_key(rank);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target(provider: &str) -> Target {
        Target {
            provider_id: provider.to_owned(),
            model: "m".to_owned(),
            protocol: None,
            model_protocol: None,
            openrouter: None,
            enabled: true,
            effort: None,
        }
    }

    fn summaries(entries: &[(&str, f64, Option<i64>)]) -> HashMap<String, ProviderQuotaSummary> {
        entries
            .iter()
            .map(|(provider, headroom, reset)| {
                (
                    (*provider).to_owned(),
                    ProviderQuotaSummary {
                        known_keys: 1,
                        best_headroom_percent: Some(*headroom),
                        next_reset_at: *reset,
                        ..Default::default()
                    },
                )
            })
            .collect()
    }

    fn order(targets: &[Target]) -> Vec<&str> {
        targets
            .iter()
            .map(|target| target.provider_id.as_str())
            .collect()
    }

    #[test]
    fn reserve_narrows_ordinary_keys_only() {
        let quota = summaries(&[("low", 15.0, None), ("roomy", 80.0, None)]);
        let rules = QuotaRules {
            reserve_percent: Some(20),
            ..Default::default()
        };
        let mut ordinary = vec![target("low"), target("roomy"), target("unknown")];
        assert!(apply_quota_rules(&mut ordinary, rules, false, &quota, 0));
        assert_eq!(order(&ordinary), ["roomy", "unknown"]);
        let mut priority = vec![target("low"), target("roomy")];
        assert!(apply_quota_rules(&mut priority, rules, true, &quota, 0));
        assert_eq!(order(&priority), ["low", "roomy"]);
        let mut reserved = vec![target("low")];
        assert!(!apply_quota_rules(&mut reserved, rules, false, &quota, 0));
    }

    #[test]
    fn avoided_providers_go_last_and_expiring_quota_goes_first() {
        let quota = summaries(&[
            ("nearly-out", 3.0, Some(1_100)),
            ("later", 50.0, Some(100_000)),
            ("soon", 40.0, Some(3_000)),
            ("sooner", 40.0, Some(2_000)),
        ]);
        let rules = QuotaRules {
            avoid_percent: Some(5),
            prefer_reset: true,
            ..Default::default()
        };
        let mut targets: Vec<Target> = ["nearly-out", "later", "unknown", "soon", "sooner"]
            .into_iter()
            .map(target)
            .collect();
        assert!(apply_quota_rules(&mut targets, rules, false, &quota, 1_000));
        assert_eq!(
            order(&targets),
            ["sooner", "soon", "later", "unknown", "nearly-out"]
        );
    }
}
