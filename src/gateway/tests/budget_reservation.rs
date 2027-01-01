//! A key with a spend cap admits one request at a time, so parallel requests
//! cannot all pass the budget check before any of them is accounted.

use super::*;
use crate::support::test_support::seed_api_key;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use tower::ServiceExt;

async fn set_key_cap(db: &crate::infra::storage::Database, key_id: &str, cap: i64) {
    let key_id = key_id.to_owned();
    db.write(move |transaction| {
        let mut record = transaction
            .get::<Record>(Table::ApiKeys, &key_id)?
            .expect("key exists");
        record.insert("max_cost_micro_usd", Field::I64(cap));
        transaction.put(Table::ApiKeys, &key_id, &record)
    })
    .await
    .expect("set cap");
}

/// Sends one request and returns the response without consuming its body, so
/// the caller decides when the request ends.
async fn send(state: &AppState, token: &str) -> axum::response::Response {
    crate::app::router(state.clone())
        .oneshot(
            Request::builder()
                .uri("/v1/models")
                .header("authorization", format!("Bearer {token}"))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response")
}

async fn fixture() -> (TestDatabase, AppState) {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.admin_key = Some("a-strong-admin-password-for-tests".to_owned());
    let state = AppState::new(config, database.db.clone());
    seed_api_key(&database.db, "capped", "Capped", "capped-token")
        .await
        .expect("seed capped key");
    seed_api_key(&database.db, "open", "Open", "open-token")
        .await
        .expect("seed open key");
    set_key_cap(&database.db, "capped", 1_000_000).await;
    (database, state)
}

#[tokio::test]
async fn capped_key_admits_one_request_until_the_previous_one_ends() {
    let (_database, state) = fixture().await;

    let first = send(&state, "capped-token").await;
    assert_eq!(first.status(), StatusCode::OK);
    for _ in 0..7 {
        let parallel = send(&state, "capped-token").await;
        assert_eq!(
            parallel.status(),
            StatusCode::TOO_MANY_REQUESTS,
            "a parallel request waits for the reservation"
        );
        assert!(parallel.headers().get("retry-after").is_some());
    }

    drop(first);
    let next = send(&state, "capped-token").await;
    assert_eq!(
        next.status(),
        StatusCode::OK,
        "the reservation is released when the response ends"
    );
}

#[tokio::test]
async fn uncapped_key_is_not_limited_by_reservations() {
    let (_database, state) = fixture().await;
    let mut held = Vec::new();
    for _ in 0..4 {
        let response = send(&state, "open-token").await;
        assert_eq!(response.status(), StatusCode::OK);
        held.push(response);
    }
}
