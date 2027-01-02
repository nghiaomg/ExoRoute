use super::*;
use crate::infra::db::webhooks::claim_quota_alert;
use crate::support::test_support::TestDatabase;
use serde_json::json;

fn snapshot(remaining: f64) -> Value {
    json!({"quotas": [
        {"id": "weekly", "label": "Weekly", "remaining_percent": remaining, "reset_at": 99},
        {"id": "free", "label": "Free", "remaining_percent": 100.0, "uncapped": true},
    ]})
}

async fn seed_key(db: &Database, key_id: &'static str) {
    db.write(move |transaction| transaction.put(Table::ProviderApiKeys, key_id, &Record::new()))
        .await
        .expect("seed key");
}

#[tokio::test]
async fn keeps_one_capped_reading_per_bucket_and_drops_expired_ones() {
    let database = TestDatabase::open().await;
    seed_key(&database.db, "key-a").await;
    let start = RETENTION_MINUTES * 2;
    record(&database.db, "key-a", &snapshot(80.0), start)
        .await
        .expect("old");
    let now = start + RETENTION_MINUTES + 60;
    record(&database.db, "key-a", &snapshot(70.0), now)
        .await
        .expect("first");
    record(&database.db, "key-a", &snapshot(60.0), now + 1)
        .await
        .expect("same bucket");

    let points = load(&database.db, "key-a", 0).await.expect("load");
    assert_eq!(
        points.len(),
        1,
        "the expired row is gone and the bucket is shared"
    );
    assert_eq!(points[0].quotas.len(), 1, "uncapped quotas are not history");
    assert_eq!(points[0].quotas[0].remaining_percent, 60.0);
}

#[tokio::test]
async fn a_deleted_key_gets_no_history() {
    let database = TestDatabase::open().await;
    record(&database.db, "gone", &snapshot(50.0), 1_000)
        .await
        .expect("ignored");
    assert!(
        load(&database.db, "gone", 0)
            .await
            .expect("load")
            .is_empty()
    );
}

#[tokio::test]
async fn one_low_quota_alert_is_claimed_per_reset_window() {
    let database = TestDatabase::open().await;
    let db = &database.db;
    let claim = |window| claim_quota_alert(db, "key", "weekly", window);
    assert!(claim(1).await.expect("first claim"));
    assert!(!claim(1).await.expect("same window"));
    assert!(claim(2).await.expect("next window"));
}
