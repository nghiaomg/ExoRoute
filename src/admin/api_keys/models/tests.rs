use super::*;
use crate::state::AppState;
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use serde_json::json;

#[tokio::test]
async fn model_breakdown_endpoint_shapes_cache_metrics_and_not_found() {
    let fixture = crate::support::test_support::TestDatabase::open().await;
    let state = AppState::new(fixture.config(), fixture.db.clone());
    crate::support::test_support::seed_api_key(
        &fixture.db,
        "key-models",
        "Model Key",
        "exo_models",
    )
    .await
    .expect("seed API key");
    let telemetry = crate::infra::telemetry::Telemetry::new(fixture.db.clone());
    let row = crate::state::RequestLogRecord {
        id: "model-log".to_owned(),
        request_id: "model-log".to_owned(),
        route_alias: "combo".to_owned(),
        route_id: None,
        provider_id: Some("opencode-go".to_owned()),
        provider_credential_id: None,
        api_key_id: Some("key-models".to_owned()),
        model: "ocg/hy4-flash-free".to_owned(),
        client_protocol: "chat_completions".to_owned(),
        upstream_protocol: Some("chat_completions".to_owned()),
        proxy_id: None,
        status: 200,
        duration_ms: 20,
        input_tokens: Some(100),
        output_tokens: Some(25),
        cached_tokens: Some(900),
        cache_input_tokens: Some(1000),
        reasoning_effort: None,
        cost_micro_usd: Some(12),
        error: None,
        first_output_ms: None,
        records_attempt: true,
    };
    telemetry.enqueue_request_log(row);
    telemetry.flush().await.expect("flush model telemetry");

    let Json(payload) = list_api_key_models(
        State(state.admin.clone()),
        Path("key-models".to_owned()),
        Query(ApiKeyModelsQuery {
            range: ApiKeyModelsRange::OneDay,
        }),
    )
    .await
    .expect("model breakdown");
    assert_eq!(payload["key_id"], json!("key-models"));
    assert_eq!(payload["range"], json!("1d"));
    assert_eq!(payload["models"][0]["model"], json!("ocg/hy4-flash-free"));
    assert_eq!(payload["models"][0]["provider"], json!("opencode-go"));
    assert_eq!(payload["models"][0]["requests"], json!(1));
    assert_eq!(payload["models"][0]["cache_read_tokens"], json!(900));
    assert_eq!(payload["models"][0]["cache_write_tokens"], json!(0));
    assert_eq!(payload["models"][0]["cache_hit_rate"], json!(90.0));

    let missing = list_api_key_models(
        State(state.admin.clone()),
        Path("missing-key".to_owned()),
        Query(ApiKeyModelsQuery::default()),
    )
    .await
    .expect_err("missing key returns 404");
    assert_eq!(missing.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn paginated_api_key_list_attaches_single_pass_model_metrics() {
    let fixture = crate::support::test_support::TestDatabase::open().await;
    let state = AppState::new(fixture.config(), fixture.db.clone());
    crate::support::test_support::seed_api_key(&fixture.db, "key-a", "Key A", "exo_key_a")
        .await
        .expect("seed key a");
    crate::support::test_support::seed_api_key(&fixture.db, "key-b", "Key B", "exo_key_b")
        .await
        .expect("seed key b");
    let telemetry = crate::infra::telemetry::Telemetry::new(fixture.db.clone());
    let make_log =
        |id: &str, key_id: &str, model: &str, status: i64| crate::state::RequestLogRecord {
            id: id.to_owned(),
            request_id: id.to_owned(),
            route_alias: "coding".to_owned(),
            route_id: None,
            provider_id: Some("provider".to_owned()),
            provider_credential_id: None,
            api_key_id: Some(key_id.to_owned()),
            model: model.to_owned(),
            client_protocol: "chat_completions".to_owned(),
            upstream_protocol: Some("chat_completions".to_owned()),
            proxy_id: None,
            status,
            duration_ms: 20,
            input_tokens: Some(10),
            output_tokens: Some(5),
            cached_tokens: Some(20),
            cache_input_tokens: Some(30),
            reasoning_effort: None,
            cost_micro_usd: Some(50),
            error: None,
            first_output_ms: None,
            records_attempt: true,
        };
    telemetry.enqueue_request_log(make_log("m-a-1", "key-a", "model-a", 200));
    telemetry.enqueue_request_log(make_log("m-a-2", "key-a", "model-a", 500));
    telemetry.enqueue_request_log(make_log("m-b-1", "key-b", "secret-model-b", 200));
    telemetry.flush().await.expect("flush request logs");

    let Json(payload) = list_api_keys(
        State(state.admin.clone()),
        Query(ApiKeyPageQuery {
            cursor: None,
            limit: Some(50),
            q: None,
            range: None,
        }),
    )
    .await
    .expect("list API keys");
    let key_a = payload["api_keys"]
        .as_array()
        .expect("key list")
        .iter()
        .find(|row| row["id"] == "key-a")
        .expect("key a result");
    let key_b = payload["api_keys"]
        .as_array()
        .expect("key list")
        .iter()
        .find(|row| row["id"] == "key-b")
        .expect("key b result");
    assert_eq!(key_a["failed_requests"], json!(1));
    assert_eq!(key_a["success_requests"], json!(1));
    assert_eq!(key_a["input_tokens"], json!(20));
    assert_eq!(key_a["cache_read_tokens"], json!(40));
    assert_eq!(key_a["cache_write_tokens"], json!(0));
    assert_eq!(key_a["spent_cost_micro_usd"], json!(100));
    assert_eq!(key_b["failed_requests"], json!(0));
    assert_eq!(key_b["spent_cost_micro_usd"], json!(50));
    assert_eq!(key_b["input_tokens"], json!(10));
    drop(fixture);
}
