use super::*;
use serde_json::json;
use std::time::Duration;

const NOW: i64 = 1_800_000_000;

fn entry(provider_id: &str, snapshot: Value, fetched_at: Instant) -> ProviderUsageCacheEntry {
    ProviderUsageCacheEntry {
        provider_id: provider_id.to_owned(),
        snapshot: Some(snapshot),
        fetched_at_ms: Some(NOW * 1_000),
        fetched_at: Some(fetched_at),
        last_attempt_at: fetched_at,
        last_error: None,
    }
}

async fn insert(
    runtime: &ProviderUsageRuntime,
    credential_id: &str,
    entry: ProviderUsageCacheEntry,
) {
    let epoch = runtime.epoch();
    runtime.insert(credential_id.to_owned(), entry, epoch).await;
}

fn quota(remaining: f64, reset_at: Option<i64>, uncapped: bool) -> Value {
    json!({
        "id": "quota",
        "label": "quota",
        "used_percent": 100.0 - remaining,
        "remaining_percent": remaining,
        "reset_at": reset_at,
        "uncapped": uncapped,
    })
}

#[tokio::test]
async fn best_key_headroom_is_its_most_depleted_quota_and_next_reset_is_the_earliest() {
    let runtime = ProviderUsageRuntime::new();
    let now = crate::state::clock::now_instant();
    insert(
        &runtime,
        "key-a",
        entry(
            "provider",
            json!({"limit_reached": false, "quotas": [
                quota(70.0, Some(NOW + 600), false),
                quota(20.0, Some(NOW + 3_600), false),
            ]}),
            now,
        ),
    )
    .await;
    insert(
        &runtime,
        "key-b",
        entry(
            "provider",
            json!({"limit_reached": false, "quotas": [quota(55.0, Some(NOW + 7_200), false)]}),
            now,
        ),
    )
    .await;

    let summaries = runtime.quota_summaries(&["provider".to_owned()], NOW).await;
    let summary = &summaries["provider"];
    assert_eq!(summary.known_keys, 2);
    assert_eq!(summary.best_headroom_percent, Some(55.0));
    assert_eq!(summary.next_reset_at, Some(NOW + 600));
    assert_eq!(summary.limit_reached_keys, 0);
    assert_eq!(summary.fetched_at_ms, Some(NOW * 1_000));
}

#[tokio::test]
async fn exhausted_keys_have_no_headroom_and_stale_or_uncapped_only_keys_are_not_headroom() {
    let runtime = ProviderUsageRuntime::new();
    let now = crate::state::clock::now_instant();
    insert(
        &runtime,
        "exhausted-key",
        entry(
            "exhausted",
            json!({"limit_reached": true, "quotas": [quota(40.0, Some(NOW + 60), false)]}),
            now,
        ),
    )
    .await;
    insert(
        &runtime,
        "uncapped-key",
        entry(
            "uncapped",
            json!({"limit_reached": false, "quotas": [quota(0.0, None, true)]}),
            now,
        ),
    )
    .await;
    let stale = now
        .checked_sub(PROVIDER_USAGE_CACHE_MAX_AGE + Duration::from_secs(60))
        .expect("instant is after process start");
    insert(
        &runtime,
        "stale-key",
        entry(
            "stale",
            json!({"limit_reached": false, "quotas": [quota(90.0, None, false)]}),
            stale,
        ),
    )
    .await;

    let requested = ["exhausted", "uncapped", "stale", "absent"].map(str::to_owned);
    let summaries = runtime.quota_summaries(&requested, NOW).await;
    let exhausted = &summaries["exhausted"];
    assert_eq!(exhausted.best_headroom_percent, Some(0.0));
    assert_eq!(exhausted.limit_reached_keys, 1);
    let uncapped = &summaries["uncapped"];
    assert_eq!(uncapped.known_keys, 1);
    assert_eq!(uncapped.best_headroom_percent, None);
    assert_eq!(uncapped.next_reset_at, None);
    assert!(!summaries.contains_key("stale"));
    assert!(!summaries.contains_key("absent"));
}

#[tokio::test]
async fn next_reset_skips_past_resets_and_uncapped_windows() {
    let runtime = ProviderUsageRuntime::new();
    let now = crate::state::clock::now_instant();
    insert(
        &runtime,
        "key",
        entry(
            "provider",
            json!({"limit_reached": false, "quotas": [
                quota(10.0, Some(NOW - 30), false),
                quota(10.0, Some(NOW + 5), true),
                quota(10.0, Some(NOW + 900), false),
            ]}),
            now,
        ),
    )
    .await;

    let summaries = runtime.quota_summaries(&["provider".to_owned()], NOW).await;
    assert_eq!(summaries["provider"].next_reset_at, Some(NOW + 900));
}

#[tokio::test]
async fn no_requested_providers_means_no_cache_scan_results() {
    let runtime = ProviderUsageRuntime::new();
    let now = crate::state::clock::now_instant();
    insert(
        &runtime,
        "key",
        entry(
            "provider",
            json!({"limit_reached": false, "quotas": [quota(50.0, None, false)]}),
            now,
        ),
    )
    .await;
    assert!(runtime.quota_summaries(&[], NOW).await.is_empty());
}
