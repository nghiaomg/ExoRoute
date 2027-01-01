//! Per-key requests-per-minute limit on gateway API keys.

use super::*;
use crate::support::test_support::seed_api_key;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use tower::ServiceExt;

async fn set_key_rpm(db: &crate::infra::storage::Database, key_id: &str, rpm: Option<i64>) {
    let key_id = key_id.to_owned();
    db.write(move |transaction| {
        let mut record = transaction
            .get::<Record>(Table::ApiKeys, &key_id)?
            .expect("key exists");
        record.insert("rpm", rpm.map(Field::I64).unwrap_or(Field::Null));
        transaction.put(Table::ApiKeys, &key_id, &record)
    })
    .await
    .expect("set rpm");
}

async fn models_status(state: &AppState, token: &str) -> (StatusCode, Option<String>) {
    let response = crate::app::router(state.clone())
        .oneshot(
            Request::builder()
                .uri("/v1/models")
                .header("authorization", format!("Bearer {token}"))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    let retry_after = response
        .headers()
        .get("retry-after")
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    (response.status(), retry_after)
}

#[tokio::test]
async fn key_rpm_limit_rejects_the_second_request_with_retry_after() {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.admin_key = Some("a-strong-admin-password-for-tests".to_owned());
    let state = AppState::new(config, database.db.clone());
    seed_api_key(&database.db, "limited", "Limited", "limited-token")
        .await
        .expect("seed key");
    seed_api_key(&database.db, "other", "Other", "other-token")
        .await
        .expect("seed key");
    set_key_rpm(&database.db, "limited", Some(1)).await;

    let (first, _) = models_status(&state, "limited-token").await;
    assert_eq!(first, StatusCode::OK);
    let (second, retry_after) = models_status(&state, "limited-token").await;
    assert_eq!(second, StatusCode::TOO_MANY_REQUESTS);
    assert!(retry_after.is_some(), "429 carries Retry-After");

    // Another key is not affected by the first key's quota.
    let (other, _) = models_status(&state, "other-token").await;
    assert_eq!(other, StatusCode::OK);
}

#[tokio::test]
async fn key_without_rpm_keeps_the_previous_behaviour() {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.admin_key = Some("a-strong-admin-password-for-tests".to_owned());
    let state = AppState::new(config, database.db.clone());
    seed_api_key(&database.db, "free", "Free", "free-token")
        .await
        .expect("seed key");
    set_key_rpm(&database.db, "free", None).await;
    for _ in 0..5 {
        assert_eq!(models_status(&state, "free-token").await.0, StatusCode::OK);
    }
}

#[tokio::test]
async fn changing_key_rpm_takes_effect_without_restart() {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.admin_key = Some("a-strong-admin-password-for-tests".to_owned());
    let state = AppState::new(config, database.db.clone());
    seed_api_key(&database.db, "dynamic", "Dynamic", "dynamic-token")
        .await
        .expect("seed key");
    set_key_rpm(&database.db, "dynamic", Some(1)).await;
    assert_eq!(
        models_status(&state, "dynamic-token").await.0,
        StatusCode::OK
    );
    assert_eq!(
        models_status(&state, "dynamic-token").await.0,
        StatusCode::TOO_MANY_REQUESTS
    );
    set_key_rpm(&database.db, "dynamic", Some(100)).await;
    assert_eq!(
        models_status(&state, "dynamic-token").await.0,
        StatusCode::OK
    );
}
