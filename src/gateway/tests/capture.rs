//! Content capture for keys the operator is debugging.

use super::*;
use crate::support::test_support::seed_api_key;
use axum::body::Body;
use axum::http::Request;
use tower::ServiceExt;

async fn send(state: &AppState, token: &str) -> String {
    let response = crate::app::router(state.clone())
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/v1/chat/completions")
                .header("authorization", format!("Bearer {token}"))
                .header("content-type", "application/json")
                .body(Body::from(
                    r#"{"model":"missing","messages":[{"role":"user","content":"secret prompt"}]}"#,
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    let body = to_bytes(response.into_body(), 64 * 1024)
        .await
        .expect("body");
    String::from_utf8(body.to_vec()).expect("utf-8")
}

#[tokio::test]
async fn only_captured_keys_have_their_content_stored_encrypted() {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.master_key = Some([7; 32]);
    let state = AppState::new(config, database.db.clone());
    for (id, token) in [("quiet", "quiet-token"), ("debug", "debug-token")] {
        seed_api_key(&database.db, id, id, token)
            .await
            .expect("seed key");
    }
    database
        .db
        .write(|transaction| {
            let mut key = transaction
                .get::<Record>(Table::ApiKeys, "debug")?
                .expect("key exists");
            key.insert(
                "capture_until",
                Field::I64(crate::support::clock::unix_seconds() + 60),
            );
            transaction.put(Table::ApiKeys, "debug", &key)
        })
        .await
        .expect("enable capture");

    send(&state, "quiet-token").await;
    let reply = send(&state, "debug-token").await;

    let mut stored = Vec::new();
    for _ in 0..200 {
        stored = database
            .db
            .read(|transaction| transaction.scan_prefix::<Record>(Table::RequestCaptures, "", 10))
            .await
            .expect("scan captures");
        if !stored.is_empty() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    assert_eq!(stored.len(), 1);
    let (id, record) = &stored[0];
    let sealed = record.bytes("request").expect("request");
    assert!(!sealed.windows(13).any(|window| window == b"secret prompt"));

    let open = |field: &'static str| {
        let context = crate::security::SecretContext::new("request_captures", id, field);
        crate::security::decrypt_secret(
            Some(&[7; 32]),
            &context,
            Some(record.bytes(field).expect("sealed field")),
        )
        .expect("decrypt")
        .expect("content")
    };
    assert!(open("request").contains("secret prompt"));
    assert_eq!(open("response"), reply);
}
