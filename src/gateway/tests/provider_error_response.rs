use super::support::*;
use super::*;

async fn opencode_error_state(
    status: StatusCode,
    error_body: Option<Value>,
) -> (TestDatabase, AppState) {
    let address = spawn_upstream(Router::new().route(
        "/zen/go/v1/chat/completions",
        post(move || {
            let status = status;
            let error_body = error_body.clone();
            async move {
                match error_body {
                    Some(body) => (status, Json(body)).into_response(),
                    None => status.into_response(),
                }
            }
        }),
    ))
    .await;

    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.master_key = Some([53_u8; 32]);
    config.allow_private_provider_urls = true;
    config.request_timeout = Duration::from_secs(2);
    let state = AppState::new(config, database.db.clone());
    crate::support::test_support::seed_provider(
        &database.db,
        crate::support::test_support::ProviderSeed {
            id: "opencode-go",
            name: "OpenCode Go Provider",
            base_url: &format!("http://{address}/zen/go/v1"),
            adapter_id: "opencode_go",
            auth_type: "bearer",
            model_prefix: "deepseek",
            preferred_protocol: "chat_completions",
            supported_protocols: &["chat_completions"],
        },
    )
    .await
    .expect("seed opencode provider");
    crate::support::test_support::seed_provider_key(
        &database.db,
        "opencode-go",
        "01-key",
        b"oc_sk_test",
        false,
    )
    .await
    .expect("seed opencode key");
    crate::support::test_support::seed_route(
        &database.db,
        "coding",
        "Coding",
        &["chat_completions"],
        &[("opencode-go", "deepseek-v4.1-flash", "chat_completions", 0)],
    )
    .await
    .expect("seed route");
    (database, state)
}

async fn rejected_gateway_response(state: &AppState) -> Response {
    handle_request_inner_with_adapter_base_url_override(
        <crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(state),
        HeaderMap::new(),
        json!({"model":"coding","messages":[{"role":"user","content":"hello"}]}),
        Protocol::ChatCompletions,
        None,
    )
    .await
}

#[tokio::test]
async fn provider_diagnostic_is_the_client_error_message() {
    let (database, state) = opencode_error_state(
        StatusCode::BAD_REQUEST,
        Some(json!({"error":{"message":"model is not available on this plan"}})),
    )
    .await;

    let response = rejected_gateway_response(&state).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let body = to_bytes(response.into_body(), 1024 * 1024)
        .await
        .expect("gateway response body");
    let payload: Value = serde_json::from_slice(&body).expect("gateway JSON");
    assert_eq!(
        payload["error"]["message"],
        "model is not available on this plan"
    );

    state.telemetry().flush().await.expect("flush request logs");
    let logs = database
        .db
        .read(|transaction| transaction.scan_prefix::<Record>(Table::RequestLogs, "", 64))
        .await
        .expect("read request logs");
    assert!(
        logs.iter().any(|(_, row)| {
            row.optional_text("error")
                .expect("log error")
                .is_some_and(|error| error.contains("opencode-go"))
        }),
        "request log should keep the provider attribution"
    );
}

#[tokio::test]
async fn empty_provider_error_body_falls_back_to_the_status_line() {
    let (_database, state) = opencode_error_state(StatusCode::BAD_REQUEST, None).await;

    let response = rejected_gateway_response(&state).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let body = to_bytes(response.into_body(), 1024 * 1024)
        .await
        .expect("gateway response body");
    let payload: Value = serde_json::from_slice(&body).expect("gateway JSON");
    assert_eq!(payload["error"]["message"], "HTTP 400 Bad Request");
}
async fn rate_limited_error_state() -> (TestDatabase, AppState) {
    let address = spawn_upstream(Router::new().route(
        "/v1/chat/completions",
        post(|| async {
            (
                StatusCode::TOO_MANY_REQUESTS,
                Json(json!({"error":{"message":"quota exceeded"}})),
            )
                .into_response()
        }),
    ))
    .await;

    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.master_key = Some([53_u8; 32]);
    config.allow_private_provider_urls = true;
    config.request_timeout = Duration::from_secs(2);
    let state = AppState::new(config, database.db.clone());
    crate::support::test_support::seed_provider(
        &database.db,
        crate::support::test_support::ProviderSeed {
            id: "nvidia-nim",
            name: "NVIDIA NIM",
            base_url: &format!("http://{address}/v1"),
            adapter_id: "generic",
            auth_type: "bearer",
            model_prefix: "nvidia",
            preferred_protocol: "chat_completions",
            supported_protocols: &["chat_completions"],
        },
    )
    .await
    .expect("seed provider");
    crate::support::test_support::seed_provider_key(
        &database.db,
        "nvidia-nim",
        "01-key",
        b"test-key",
        false,
    )
    .await
    .expect("seed key");
    crate::support::test_support::seed_route(
        &database.db,
        "coding",
        "Coding",
        &["chat_completions"],
        &[("nvidia-nim", "model-free", "chat_completions", 0)],
    )
    .await
    .expect("seed route");
    (database, state)
}

#[tokio::test]
async fn rate_limited_client_error_never_names_the_provider() {
    let (database, state) = rate_limited_error_state().await;

    let response = rejected_gateway_response(&state).await;
    assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
    let body = to_bytes(response.into_body(), 1024 * 1024)
        .await
        .expect("gateway response body");
    let payload: Value = serde_json::from_slice(&body).expect("gateway JSON");
    let message = payload["error"]["message"].as_str().expect("error message");
    assert_eq!(
        message,
        "rate-limited all available API keys (last response HTTP 429)"
    );
    assert!(
        !message.contains("nvidia-nim"),
        "client error leaked provider: {message}"
    );

    state.telemetry().flush().await.expect("flush request logs");
    let logs = database
        .db
        .read(|transaction| transaction.scan_prefix::<Record>(Table::RequestLogs, "", 64))
        .await
        .expect("read request logs");
    assert!(
        logs.iter().any(|(_, row)| {
            row.optional_text("error")
                .expect("log error")
                .is_some_and(|error| error.contains("nvidia-nim"))
        }),
        "request log should keep the provider attribution"
    );
}
