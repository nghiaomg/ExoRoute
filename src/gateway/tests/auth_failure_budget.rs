//! An address that has used up its gateway authentication-failure budget is
//! refused before any API key lookup, so guessing cannot reach the database.

use super::*;
use crate::support::test_support::seed_api_key;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use tower::ServiceExt;

/// Failures allowed per address per minute (`gateway_auth_failure_limiter`).
const FAILURE_BUDGET: usize = 600;

async fn status_from(state: &AppState, token: &str, peer: [u8; 4]) -> StatusCode {
    let mut request = Request::builder()
        .uri("/v1/models")
        .header("authorization", format!("Bearer {token}"))
        .body(Body::empty())
        .expect("request");
    request
        .extensions_mut()
        .insert(axum::extract::ConnectInfo(std::net::SocketAddr::from((
            peer, 40_000,
        ))));
    crate::app::router(state.clone())
        .oneshot(request)
        .await
        .expect("response")
        .status()
}

#[tokio::test]
async fn exhausted_failure_budget_refuses_a_valid_key_before_lookup() {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.admin_key = Some("a-strong-admin-password-for-tests".to_owned());
    let state = AppState::new(config, database.db.clone());
    seed_api_key(&database.db, "valid", "Valid", "valid-token")
        .await
        .expect("seed key");

    let guessing = [203, 0, 113, 9];
    for _ in 0..FAILURE_BUDGET {
        assert_eq!(
            status_from(&state, "guessed-token-value", guessing).await,
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(
        status_from(&state, "valid-token", guessing).await,
        StatusCode::TOO_MANY_REQUESTS,
        "the address is refused even with a valid key"
    );
    assert_eq!(
        status_from(&state, "valid-token", [203, 0, 113, 10]).await,
        StatusCode::OK,
        "other addresses are unaffected"
    );
}
