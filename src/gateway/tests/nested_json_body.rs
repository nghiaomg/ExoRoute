//! A request body whose strings hold further JSON documents must be refused, not
//! parsed recursively until the stack overflows and the process aborts.

use super::*;
use crate::support::test_support::seed_api_key;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use tower::ServiceExt;

/// Nests documents under the private key `serde_json` uses for raw values. Each
/// level restarts the parser's own depth limit in affected versions.
fn nested_body(levels: usize) -> String {
    let mut nested = "1".to_owned();
    for _ in 0..levels {
        let text = format!("{}{nested}{}", "[".repeat(120), "]".repeat(120))
            .replace('\\', "\\u005c")
            .replace('"', "\\u0022");
        nested = format!(r#"{{"$serde_json::private::RawValue":"{text}"}}"#);
    }
    nested
}

#[tokio::test]
async fn deeply_nested_raw_values_are_a_bad_request() {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.admin_key = Some("a-strong-admin-password-for-tests".to_owned());
    let state = AppState::new(config, database.db.clone());
    seed_api_key(&database.db, "valid", "Valid", "valid-token")
        .await
        .expect("seed key");
    let mut request = Request::builder()
        .method("POST")
        .uri("/v1/chat/completions")
        .header("authorization", "Bearer valid-token")
        .header("content-type", "application/json")
        .body(Body::from(nested_body(100)))
        .expect("request");
    request
        .extensions_mut()
        .insert(axum::extract::ConnectInfo(std::net::SocketAddr::from((
            [127, 0, 0, 1],
            40_000,
        ))));
    let response = crate::app::router(state)
        .oneshot(request)
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}
