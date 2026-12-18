use super::support::{retry_execution_settings, spawn_upstream};
use super::*;
use crate::provider_adapters::OPENCODE_GO_ADAPTER_ID;
use crate::state::AppState;
use crate::support::test_support::{ProviderSeed, TestDatabase, seed_provider, seed_provider_key};

const MASTER_KEY: [u8; 32] = [53_u8; 32];

async fn chat_upstream() -> axum::response::Response {
    Json(json!({
        "id": "chatcmpl-unknown",
        "model": "hungerg-free",
        "choices": [{
            "index": 0,
            "message": {"role": "assistant", "content": "served"},
            "finish_reason": "stop"
        }],
        "usage": {"prompt_tokens": 3, "completion_tokens": 2}
    }))
    .into_response()
}

#[tokio::test]
async fn unknown_opencode_model_uses_provider_preferred_protocol() {
    let address = spawn_upstream(
        Router::new().route("/v1/chat/completions", axum::routing::post(chat_upstream)),
    )
    .await;
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.master_key = Some(MASTER_KEY);
    config.allow_private_provider_urls = true;
    let state = AppState::new(config, database.db.clone());
    seed_provider(
        &database.db,
        ProviderSeed {
            id: "opencode",
            name: "OpenCode Go",
            base_url: &format!("http://{address}/v1"),
            adapter_id: OPENCODE_GO_ADAPTER_ID,
            auth_type: "bearer",
            model_prefix: "ocg",
            preferred_protocol: "chat_completions",
            supported_protocols: &["chat_completions"],
        },
    )
    .await
    .expect("seed OpenCode provider");
    seed_provider_key(&database.db, "opencode", "key-1", b"test-key", false)
        .await
        .expect("seed provider key");

    let response = execute_with_server_retries(
        <crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state),
        HeaderMap::new(),
        Arc::new(json!({
            "model": "ocg/hungerg-free",
            "messages": [{"role":"user","content":"hello"}]
        })),
        Protocol::ChatCompletions,
        None,
        retry_execution_settings(),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = axum::body::to_bytes(response.into_body(), 1024 * 1024)
        .await
        .expect("response body");
    assert!(String::from_utf8_lossy(&body).contains("served"));
}
