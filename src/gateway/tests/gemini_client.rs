use super::support::*;
use super::*;
use crate::support::test_support::seed_api_key;
use tower::ServiceExt;

async fn chat_completion_upstream() -> Json<Value> {
    Json(json!({
        "id": "chatcmpl-1",
        "object": "chat.completion",
        "model": "model-a",
        "choices": [{
            "index": 0,
            "message": {"role": "assistant", "content": "hello from upstream"},
            "finish_reason": "stop"
        }],
        "usage": {"prompt_tokens": 11, "completion_tokens": 5, "total_tokens": 16}
    }))
}

async fn chat_stream_upstream() -> Response {
    sse_response(COMPLETE_CHAT_STREAM)
}

fn gemini_request_body() -> Arc<Value> {
    Arc::new(json!({
        "model": "coding",
        "contents": [{"role": "user", "parts": [{"text": "hello"}]}],
    }))
}

async fn seed_gemini_route(database: &TestDatabase, address: std::net::SocketAddr) {
    seed_http_provider(
        &database.db,
        format!("http://{address}"),
        "chat_completions",
        &["chat_completions"],
    )
    .await;
    crate::support::test_support::seed_route(
        &database.db,
        "coding",
        "Coding",
        &["google_generate_content"],
        &[("provider", "model-a", "chat_completions", 0)],
    )
    .await
    .expect("seed Gemini route");
}

#[test]
fn gemini_method_suffix_selects_generate_or_stream() {
    assert_eq!(
        parse_gemini_model_action("gemini-2.5-flash:generateContent"),
        Ok(("gemini-2.5-flash", false))
    );
    assert_eq!(
        parse_gemini_model_action("gemini-2.5-flash:streamGenerateContent"),
        Ok(("gemini-2.5-flash", true))
    );
    assert!(parse_gemini_model_action("gemini-2.5-flash:countTokens").is_err());
    assert!(parse_gemini_model_action(":generateContent").is_err());
    assert!(parse_gemini_model_action("gemini-2.5-flash").is_err());
}

#[tokio::test]
async fn gemini_generate_content_is_served_through_a_chat_target() {
    let address =
        spawn_upstream(Router::new().route("/v1/chat/completions", post(chat_completion_upstream)))
            .await;
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.allow_private_provider_urls = true;
    config.request_timeout = Duration::from_secs(2);
    let state = AppState::new(config, database.db.clone());
    seed_gemini_route(&database, address).await;

    let response = execute_with_server_retries(
        <crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state),
        HeaderMap::new(),
        gemini_request_body(),
        Protocol::GoogleGenerateContent,
        None,
        retry_execution_settings(),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = to_bytes(response.into_body(), 1024 * 1024)
        .await
        .expect("Gemini body");
    let payload: Value = serde_json::from_slice(&body).expect("Gemini JSON");
    assert_eq!(
        payload["candidates"][0]["content"]["parts"][0]["text"],
        "hello from upstream"
    );
    assert_eq!(payload["candidates"][0]["finishReason"], "STOP");
    assert_eq!(payload["usageMetadata"]["promptTokenCount"], 11);
    assert_eq!(payload["usageMetadata"]["candidatesTokenCount"], 5);
}

#[tokio::test]
async fn gemini_stream_is_served_as_sse_chunks_without_a_done_sentinel() {
    let address =
        spawn_upstream(Router::new().route("/v1/chat/completions", post(chat_stream_upstream)))
            .await;
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.allow_private_provider_urls = true;
    config.request_timeout = Duration::from_secs(2);
    let state = AppState::new(config, database.db.clone());
    seed_gemini_route(&database, address).await;

    let mut body = gemini_request_body().as_ref().clone();
    body["stream"] = json!(true);
    let response = execute_with_server_retries(
        <crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state),
        HeaderMap::new(),
        Arc::new(body),
        Protocol::GoogleGenerateContent,
        None,
        retry_execution_settings(),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = to_bytes(response.into_body(), 1024 * 1024)
        .await
        .expect("Gemini stream body");
    let text = String::from_utf8(bytes.to_vec()).expect("UTF-8 stream");
    assert!(!text.contains("[DONE]"), "{text}");
    assert!(!text.contains("chat.completion.chunk"), "{text}");
    let frames: Vec<Value> = text
        .split("\n\n")
        .filter_map(|frame| frame.strip_prefix("data: "))
        .map(|json| serde_json::from_str(json).expect("Gemini chunk JSON"))
        .collect();
    assert!(
        frames
            .iter()
            .any(|chunk| chunk["candidates"][0]["content"]["parts"][0]["text"] == "hi"),
        "{text}"
    );
    let last = frames.last().expect("at least one chunk");
    assert_eq!(last["candidates"][0]["finishReason"], "STOP");
    assert_eq!(last["usageMetadata"]["promptTokenCount"], 11);
    assert_eq!(last["usageMetadata"]["candidatesTokenCount"], 5);
}

#[tokio::test]
async fn gemini_routes_authenticate_with_goog_api_key_and_refuse_unsupported_methods() {
    let address =
        spawn_upstream(Router::new().route("/v1/chat/completions", post(chat_completion_upstream)))
            .await;
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.allow_private_provider_urls = true;
    config.admin_key = Some("a-strong-admin-password-for-tests".to_owned());
    let state = AppState::new(config, database.db.clone());
    seed_gemini_route(&database, address).await;
    seed_api_key(&database.db, "gemini-key", "Gemini", "gemini-token")
        .await
        .expect("seed key");

    let get = |uri: &str, token: &str| {
        Request::builder()
            .uri(uri)
            .header("x-goog-api-key", token)
            .body(Body::empty())
            .expect("GET request")
    };
    let listing = crate::app::router(state.clone())
        .oneshot(get("/v1beta/models", "gemini-token"))
        .await
        .expect("models response");
    assert_eq!(listing.status(), StatusCode::OK);
    let payload: Value = serde_json::from_slice(
        &to_bytes(listing.into_body(), 1024 * 1024)
            .await
            .expect("models body"),
    )
    .expect("models JSON");
    assert!(
        payload["models"]
            .as_array()
            .expect("model list")
            .iter()
            .any(|model| model["name"] == "models/coding"
                && model["supportedGenerationMethods"][0] == "generateContent"),
        "{payload}"
    );

    let rejected = crate::app::router(state.clone())
        .oneshot(get("/v1beta/models", "wrong-token"))
        .await
        .expect("rejected response");
    assert_eq!(rejected.status(), StatusCode::UNAUTHORIZED);

    let post = |uri: &str, body: &str| {
        Request::builder()
            .method("POST")
            .uri(uri)
            .header("x-goog-api-key", "gemini-token")
            .header("content-type", "application/json")
            .body(Body::from(body.to_owned()))
            .expect("POST request")
    };
    let valid = r#"{"contents":[{"role":"user","parts":[{"text":"hello"}]}]}"#;
    let generated = crate::app::router(state.clone())
        .oneshot(post("/v1beta/models/coding:generateContent", valid))
        .await
        .expect("generate response");
    assert_eq!(generated.status(), StatusCode::OK);

    let streaming_without_sse = crate::app::router(state.clone())
        .oneshot(post("/v1beta/models/coding:streamGenerateContent", valid))
        .await
        .expect("stream response");
    assert_eq!(streaming_without_sse.status(), StatusCode::BAD_REQUEST);
    let refusal: Value = serde_json::from_slice(
        &to_bytes(streaming_without_sse.into_body(), 1024 * 1024)
            .await
            .expect("refusal body"),
    )
    .expect("refusal JSON");
    assert_eq!(refusal["error"]["code"], 400);
    assert_eq!(refusal["error"]["status"], "INVALID_ARGUMENT");

    let unsupported_method = crate::app::router(state.clone())
        .oneshot(post("/v1beta/models/coding:countTokens", valid))
        .await
        .expect("countTokens response");
    assert_eq!(unsupported_method.status(), StatusCode::NOT_FOUND);

    let unknown_path = crate::app::router(state)
        .oneshot(get("/v1beta/unknown", "gemini-token"))
        .await
        .expect("unknown path response");
    assert_eq!(unknown_path.status(), StatusCode::NOT_FOUND);
}

const CHAT_TOOL_CALL_STREAM: &str = concat!(
    "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"call_1\",\"type\":\"function\",\"function\":{\"name\":\"get_weather\",\"arguments\":\"{\\\"city\\\":\"}}]},\"finish_reason\":null}]}\n\n",
    "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"function\":{\"arguments\":\"\\\"Hanoi\\\"}\"}}]},\"finish_reason\":null}]}\n\n",
    "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"tool_calls\"}],\"usage\":{\"prompt_tokens\":20,\"completion_tokens\":9}}\n\n",
    "data: [DONE]\n\n",
);

async fn chat_tool_stream_upstream() -> Response {
    sse_response(CHAT_TOOL_CALL_STREAM)
}

#[tokio::test]
async fn chat_tool_call_stream_reaches_a_gemini_client_as_one_function_call_part() {
    let address = spawn_upstream(
        Router::new().route("/v1/chat/completions", post(chat_tool_stream_upstream)),
    )
    .await;
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.allow_private_provider_urls = true;
    config.request_timeout = Duration::from_secs(2);
    let state = AppState::new(config, database.db.clone());
    seed_gemini_route(&database, address).await;

    let mut body = gemini_request_body().as_ref().clone();
    body["stream"] = json!(true);
    let response = execute_with_server_retries(
        <crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state),
        HeaderMap::new(),
        Arc::new(body),
        Protocol::GoogleGenerateContent,
        None,
        retry_execution_settings(),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = to_bytes(response.into_body(), 1024 * 1024)
        .await
        .expect("Gemini stream body");
    let text = String::from_utf8(bytes.to_vec()).expect("UTF-8 stream");
    let frames: Vec<Value> = text
        .split("\n\n")
        .filter_map(|frame| frame.strip_prefix("data: "))
        .map(|json| serde_json::from_str(json).expect("Gemini chunk JSON"))
        .collect();
    let function_parts: Vec<Value> = frames
        .iter()
        .flat_map(|chunk| {
            chunk["candidates"][0]["content"]["parts"]
                .as_array()
                .cloned()
                .unwrap_or_default()
        })
        .filter(|part| part.get("functionCall").is_some())
        .collect();
    assert_eq!(function_parts.len(), 1, "{text}");
    assert_eq!(function_parts[0]["functionCall"]["name"], "get_weather");
    assert_eq!(function_parts[0]["functionCall"]["args"]["city"], "Hanoi");
    assert_eq!(function_parts[0]["functionCall"]["id"], "call_1");
    let last = frames.last().expect("at least one chunk");
    assert_eq!(last["candidates"][0]["finishReason"], "STOP");
    assert!(!text.contains("tool_calls"), "{text}");
    assert!(!text.contains("chat.completion.chunk"), "{text}");
}
