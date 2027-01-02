//! HTTP-level tests for the MCP endpoint. They run through the application
//! router, so the origin guard, the gateway key middleware and the body limit
//! are the production ones.

use crate::{
    app,
    state::{AppState, RequestLogRecord},
    support::test_support::{TestDatabase, seed_api_key},
};
use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Method, Request, StatusCode, header, request::Builder},
};
use serde_json::{Value, json};
use tower::ServiceExt;

const TOKEN_A: &str = "exo_mcp_test_token_key_a_0001";
const TOKEN_B: &str = "exo_mcp_test_token_key_b_0002";

struct Harness {
    state: AppState,
    router: Router,
    _database: TestDatabase,
}

async fn harness(enabled: bool) -> Harness {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.mcp_enabled = enabled;
    seed_api_key(&database.db, "key-a", "Key A", TOKEN_A)
        .await
        .expect("seed key A");
    seed_api_key(&database.db, "key-b", "Key B", TOKEN_B)
        .await
        .expect("seed key B");
    let state = AppState::new(config, database.db.clone());
    let router = app::router(state.clone());
    Harness {
        state,
        router,
        _database: database,
    }
}

fn post_mcp() -> Builder {
    Request::builder()
        .method(Method::POST)
        .uri("/mcp")
        .header(header::CONTENT_TYPE, "application/json")
}

fn with_key(builder: Builder, token: &str) -> Builder {
    builder.header(header::AUTHORIZATION, format!("Bearer {token}"))
}

async fn send(router: &Router, request: Request<Body>) -> (StatusCode, Value) {
    let response = router
        .clone()
        .oneshot(request)
        .await
        .expect("router responds");
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 1024 * 1024)
        .await
        .expect("body reads");
    let body = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).expect("JSON body")
    };
    (status, body)
}

async fn rpc(router: &Router, token: &str, message: Value) -> (StatusCode, Value) {
    let request = with_key(post_mcp(), token)
        .body(Body::from(message.to_string()))
        .expect("request");
    send(router, request).await
}

fn error_code(body: &Value) -> i64 {
    body["error"]["code"].as_i64().expect("error code")
}

/// The JSON a tool returned in its text content.
fn tool_payload(body: &Value) -> Value {
    let text = body["result"]["content"][0]["text"]
        .as_str()
        .expect("tool text content");
    serde_json::from_str(text).expect("tool payload is JSON")
}

async fn call_tool(
    router: &Router,
    token: &str,
    name: &str,
    arguments: Value,
) -> (StatusCode, Value) {
    rpc(
        router,
        token,
        json!({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments}}),
    )
    .await
}

fn log(id: &str, key_id: &str, model: &str) -> RequestLogRecord {
    RequestLogRecord {
        id: id.to_owned(),
        request_id: id.to_owned(),
        route_alias: "coding".to_owned(),
        route_id: None,
        provider_id: Some("provider".to_owned()),
        provider_credential_id: None,
        api_key_id: Some(key_id.to_owned()),
        model: model.to_owned(),
        client_protocol: "chat_completions".to_owned(),
        upstream_protocol: None,
        proxy_id: None,
        status: 200,
        duration_ms: 12,
        input_tokens: Some(100),
        output_tokens: Some(20),
        cached_tokens: None,
        cache_input_tokens: None,
        reasoning_effort: None,
        cost_micro_usd: Some(500),
        error: None,
        first_output_ms: None,
        records_attempt: true,
    }
}

/// Feeds one successful request through telemetry, so the usage windows count it.
async fn emit_usage(state: &AppState, key_id: &str, model: &str) {
    let analytics = state.telemetry().start_request(key_id.to_owned());
    analytics.set_requested_model(Some(model));
    analytics.set_token_usage(Some(100), Some(20));
    analytics.finish(true);
    state.telemetry().record_api_key_usage(key_id.to_owned());
}

#[tokio::test]
async fn endpoint_is_not_served_until_enabled() {
    let harness = harness(false).await;
    let (status, body) = rpc(
        &harness.router,
        TOKEN_A,
        json!({"jsonrpc": "2.0", "id": 1, "method": "ping"}),
    )
    .await;
    assert!(!status.is_success(), "disabled endpoint answered: {status}");
    assert!(body.get("jsonrpc").is_none());
}

#[tokio::test]
async fn requests_without_a_valid_gateway_key_are_refused() {
    let harness = harness(true).await;
    let ping = json!({"jsonrpc": "2.0", "id": 1, "method": "ping"});
    let anonymous = post_mcp()
        .body(Body::from(ping.to_string()))
        .expect("request");
    assert_eq!(
        send(&harness.router, anonymous).await.0,
        StatusCode::UNAUTHORIZED
    );
    let (status, _) = rpc(&harness.router, "exo_not_a_real_key", ping).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn an_origin_header_is_refused_before_authentication_and_with_a_key() {
    let harness = harness(true).await;
    let ping = json!({"jsonrpc": "2.0", "id": 1, "method": "ping"}).to_string();
    let anonymous = post_mcp()
        .header(header::ORIGIN, "https://attacker.example")
        .body(Body::from(ping.clone()))
        .expect("request");
    assert_eq!(
        send(&harness.router, anonymous).await.0,
        StatusCode::FORBIDDEN
    );
    let with_key_request = with_key(post_mcp(), TOKEN_A)
        .header(header::ORIGIN, "http://127.0.0.1:8686")
        .body(Body::from(ping))
        .expect("request");
    assert_eq!(
        send(&harness.router, with_key_request).await.0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn initialize_negotiates_a_supported_revision() {
    let harness = harness(true).await;
    let (status, body) = rpc(
        &harness.router,
        TOKEN_A,
        json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["id"], 1);
    assert_eq!(body["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(body["result"]["serverInfo"]["name"], "exoroute");
    assert!(body["result"]["capabilities"]["tools"].is_object());

    let (_, unknown) = rpc(
        &harness.router,
        TOKEN_A,
        json!({"jsonrpc": "2.0", "id": 2, "method": "initialize", "params": {"protocolVersion": "1999-01-01"}}),
    )
    .await;
    assert_eq!(unknown["result"]["protocolVersion"], "2025-11-25");

    let (_, missing) = rpc(
        &harness.router,
        TOKEN_A,
        json!({"jsonrpc": "2.0", "id": 3, "method": "initialize", "params": {}}),
    )
    .await;
    assert_eq!(error_code(&missing), -32602);
}

#[tokio::test]
async fn notifications_and_client_responses_get_no_body() {
    let harness = harness(true).await;
    let notification = with_key(post_mcp(), TOKEN_A)
        .body(Body::from(
            json!({"jsonrpc": "2.0", "method": "notifications/initialized"}).to_string(),
        ))
        .expect("request");
    let (status, body) = send(&harness.router, notification).await;
    assert_eq!(status, StatusCode::ACCEPTED);
    assert_eq!(body, Value::Null);

    let (status, _) = rpc(
        &harness.router,
        TOKEN_A,
        json!({"jsonrpc": "2.0", "id": 9, "result": {}}),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
}

#[tokio::test]
async fn tools_list_offers_only_read_only_tools() {
    let harness = harness(true).await;
    let (status, body) = rpc(
        &harness.router,
        TOKEN_A,
        json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let tools = body["result"]["tools"].as_array().expect("tools array");
    let names: Vec<&str> = tools
        .iter()
        .map(|tool| tool["name"].as_str().expect("tool name"))
        .collect();
    assert_eq!(names, ["get_usage", "list_recent_requests"]);
    for tool in tools {
        assert_eq!(tool["annotations"]["readOnlyHint"], true);
        assert_eq!(tool["annotations"]["destructiveHint"], false);
        assert_eq!(tool["inputSchema"]["additionalProperties"], false);
    }

    let (_, pong) = rpc(
        &harness.router,
        TOKEN_A,
        json!({"jsonrpc": "2.0", "id": 2, "method": "ping"}),
    )
    .await;
    assert_eq!(pong["result"], json!({}));
}

#[tokio::test]
async fn protocol_version_header_must_name_a_supported_revision() {
    let harness = harness(true).await;
    let ping = json!({"jsonrpc": "2.0", "id": 1, "method": "ping"}).to_string();
    let unsupported = with_key(post_mcp(), TOKEN_A)
        .header("mcp-protocol-version", "1999-01-01")
        .body(Body::from(ping.clone()))
        .expect("request");
    let (status, body) = send(&harness.router, unsupported).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(error_code(&body), -32600);

    let supported = with_key(post_mcp(), TOKEN_A)
        .header("mcp-protocol-version", "2025-06-18")
        .body(Body::from(ping))
        .expect("request");
    assert_eq!(send(&harness.router, supported).await.0, StatusCode::OK);
}

#[tokio::test]
async fn get_usage_counts_only_the_calling_keys_requests() {
    let harness = harness(true).await;
    for (id, key, model) in [
        ("usage-a1", "key-a", "model-a"),
        ("usage-b1", "key-b", "model-b"),
        ("usage-b2", "key-b", "model-b"),
    ] {
        emit_usage(&harness.state, key, model).await;
        harness.state.enqueue_request_log(log(id, key, model));
    }
    harness
        .state
        .telemetry()
        .flush()
        .await
        .expect("flush telemetry");

    let (status, body) = call_tool(
        &harness.router,
        TOKEN_A,
        "get_usage",
        json!({"range": "7d"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let usage = tool_payload(&body);
    assert_eq!(usage["key"]["id"], "key-a");
    assert_eq!(usage["range"], "7d");
    assert_eq!(usage["summary"]["total_requests"], 1);
    assert_eq!(usage["models"][0]["model"], "model-a");
    assert!(!body.to_string().contains("model-b"));
    assert!(!body.to_string().contains(TOKEN_A));

    let (_, other) = call_tool(&harness.router, TOKEN_B, "get_usage", json!({})).await;
    let other = tool_payload(&other);
    assert_eq!(other["key"]["id"], "key-b");
    assert_eq!(other["range"], "7d");
    assert_eq!(other["summary"]["total_requests"], 2);
}

#[tokio::test]
async fn get_usage_rejects_unknown_windows_and_fields() {
    let harness = harness(true).await;
    let (_, unknown_window) = call_tool(
        &harness.router,
        TOKEN_A,
        "get_usage",
        json!({"range": "1d"}),
    )
    .await;
    assert_eq!(error_code(&unknown_window), -32602);

    let (_, extra_field) = call_tool(
        &harness.router,
        TOKEN_A,
        "get_usage",
        json!({"range": "7d", "key_id": "key-b"}),
    )
    .await;
    assert_eq!(error_code(&extra_field), -32602);
}

#[tokio::test]
async fn list_recent_requests_is_scoped_bounded_and_content_free() {
    let harness = harness(true).await;
    for (id, key, model) in [
        ("log-a1", "key-a", "alpha-1"),
        ("log-a2", "key-a", "alpha-2"),
        ("log-a3", "key-a", "alpha-3"),
        ("log-b1", "key-b", "beta-1"),
    ] {
        harness.state.enqueue_request_log(log(id, key, model));
    }
    harness
        .state
        .telemetry()
        .flush()
        .await
        .expect("flush telemetry");

    let (status, body) = call_tool(
        &harness.router,
        TOKEN_A,
        "list_recent_requests",
        json!({"limit": 2}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let payload = tool_payload(&body);
    let requests = payload["requests"].as_array().expect("requests array");
    assert_eq!(requests.len(), 2);
    for request in requests {
        assert!(
            request["model"]
                .as_str()
                .expect("model")
                .starts_with("alpha-")
        );
        assert!(request.get("request_body").is_none());
        assert!(request.get("response_body").is_none());
    }
    assert!(!body.to_string().contains("beta-1"));

    for invalid in [
        json!({"limit": 0}),
        json!({"limit": 65}),
        json!({"limit": "5"}),
    ] {
        let (_, rejected) =
            call_tool(&harness.router, TOKEN_A, "list_recent_requests", invalid).await;
        assert_eq!(error_code(&rejected), -32602);
    }
}

#[tokio::test]
async fn unknown_methods_tools_and_argument_shapes_are_json_rpc_errors() {
    let harness = harness(true).await;
    let (_, method) = rpc(
        &harness.router,
        TOKEN_A,
        json!({"jsonrpc": "2.0", "id": 1, "method": "resources/list"}),
    )
    .await;
    assert_eq!(error_code(&method), -32601);

    let (_, tool) = call_tool(&harness.router, TOKEN_A, "delete_keys", json!({})).await;
    assert_eq!(error_code(&tool), -32602);

    let (_, shape) = call_tool(&harness.router, TOKEN_A, "get_usage", json!(["7d"])).await;
    assert_eq!(error_code(&shape), -32602);
}

#[tokio::test]
async fn batches_and_malformed_messages_are_refused() {
    let harness = harness(true).await;
    let batch = with_key(post_mcp(), TOKEN_A)
        .body(Body::from(
            json!([{"jsonrpc": "2.0", "id": 1, "method": "ping"}]).to_string(),
        ))
        .expect("request");
    let (status, body) = send(&harness.router, batch).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(error_code(&body), -32600);

    let not_json = with_key(post_mcp(), TOKEN_A)
        .body(Body::from("{"))
        .expect("request");
    let (status, body) = send(&harness.router, not_json).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(error_code(&body), -32700);

    let (status, body) = rpc(&harness.router, TOKEN_A, json!({"jsonrpc": "2.0", "id": 1})).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(error_code(&body), -32600);

    let null_id = rpc(
        &harness.router,
        TOKEN_A,
        json!({"jsonrpc": "2.0", "id": null, "method": "ping"}),
    )
    .await;
    assert_eq!(null_id.0, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn get_is_not_allowed_and_bodies_are_bounded_by_type_and_size() {
    let harness = harness(true).await;
    let get = with_key(Request::builder().method(Method::GET).uri("/mcp"), TOKEN_A)
        .body(Body::empty())
        .expect("request");
    assert_eq!(
        send(&harness.router, get).await.0,
        StatusCode::METHOD_NOT_ALLOWED
    );

    let text = with_key(
        Request::builder()
            .method(Method::POST)
            .uri("/mcp")
            .header(header::CONTENT_TYPE, "text/plain"),
        TOKEN_A,
    )
    .body(Body::from("{}"))
    .expect("request");
    assert_eq!(
        send(&harness.router, text).await.0,
        StatusCode::UNSUPPORTED_MEDIA_TYPE
    );

    let oversized = with_key(post_mcp(), TOKEN_A)
        .body(Body::from(" ".repeat(64 * 1024 + 1)))
        .expect("request");
    assert_eq!(
        send(&harness.router, oversized).await.0,
        StatusCode::PAYLOAD_TOO_LARGE
    );
}
