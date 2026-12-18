use super::*;
use crate::admin::request_logs::lookup::lookup_request_api_key_name;
use crate::admin::request_logs::query::RequestLogQuery;
use crate::{
    infra::storage::{Field, Record, Table},
    state::AppState,
    support::test_support::TestDatabase,
};
use axum::response::IntoResponse as _;

#[tokio::test]
async fn request_live_sse_sends_snapshot_and_releases_connection_slot() {
    use http_body_util::BodyExt;

    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let response = request_events(
        State(state.admin.clone()),
        State(
            <std::sync::Arc<crate::state::RequestLiveRegistry> as axum::extract::FromRef<
                AppState,
            >>::from_ref(&state),
        ),
        State(
            <tokio::sync::watch::Sender<bool> as axum::extract::FromRef<AppState>>::from_ref(
                &state,
            ),
        ),
    )
    .await
    .expect("request live SSE response")
    .into_response();
    assert!(
        response
            .headers()
            .get(axum::http::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|value| value.starts_with("text/event-stream"))
    );
    let mut body = response.into_body();
    let frame = tokio::time::timeout(Duration::from_secs(1), body.frame())
        .await
        .expect("request live snapshot timeout")
        .expect("request live snapshot frame")
        .expect("valid request live SSE frame")
        .into_data()
        .expect("request live SSE data");
    let frame = String::from_utf8_lossy(&frame);
    assert!(frame.contains("request-snapshot"));
    assert!(frame.contains(r#""requests":[]"#));
    assert!(frame.contains(r#""truncated":false"#));
    assert!(frame.contains(r#""limit":64"#));
    assert_eq!(
        state.admin.admin_upstream_event_streams.available_permits(),
        7
    );
    drop(body);
    assert_eq!(
        state.admin.admin_upstream_event_streams.available_permits(),
        8
    );
}

fn request_log_record(id: &str, created_at: &str, error: Option<&str>) -> Record {
    Record::new()
        .with("id", Field::Text(id.to_owned()))
        .with("request_id", Field::Text(format!("request-{id}")))
        .with("route_alias", Field::Text("coding".to_owned()))
        .with("provider_id", Field::Text("provider".to_owned()))
        .with("provider_credential_id", Field::Null)
        .with("api_key_id", Field::Null)
        .with("model", Field::Text("mock-model".to_owned()))
        .with(
            "client_protocol",
            Field::Text("chat_completions".to_owned()),
        )
        .with(
            "upstream_protocol",
            Field::Text("chat_completions".to_owned()),
        )
        .with(
            "status",
            Field::I64(if error.is_some() { 502 } else { 200 }),
        )
        .with("duration_ms", Field::I64(10))
        .with("input_tokens", Field::Null)
        .with("output_tokens", Field::Null)
        .with("cost_micro_usd", Field::Null)
        .with(
            "error",
            error
                .map(|value| Field::Text(value.to_owned()))
                .unwrap_or(Field::Null),
        )
        .with("created_at", Field::Text(created_at.to_owned()))
}

#[tokio::test]
async fn requests_page_reads_legacy_ascending_time_index_and_keeps_provider_errors() {
    let database = TestDatabase::open().await;
    let entries = [
        (
            "log-old",
            "2026-09-15 07:08:00",
            Some("provider 'provider' returned HTTP 502: upstream unavailable"),
        ),
        ("log-middle", "2026-09-15 07:09:00", None),
        ("log-new", "2026-09-15 07:10:00", None),
    ];
    database
        .db
        .write(move |transaction| {
            for (id, created_at, error) in entries {
                transaction.put(
                    Table::RequestLogs,
                    id,
                    &request_log_record(id, created_at, error),
                )?;
                let index_key = crate::infra::db::request_log_index_key(created_at, id)?;
                transaction.put(Table::RequestLogIndex, &index_key, &id.to_owned())?;
            }
            Ok(())
        })
        .await
        .expect("seed legacy request logs");

    let state = AppState::new(database.config(), database.db.clone());
    let Json(first_page) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(2),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("list first request page");
    assert_eq!(
        first_page["requests"]
            .as_array()
            .expect("request array")
            .iter()
            .map(|request| request["id"].as_str().expect("request id"))
            .collect::<Vec<_>>(),
        ["log-new", "log-middle"]
    );

    let cursor = first_page["next_cursor"]
        .as_str()
        .expect("next request cursor")
        .to_owned();
    let Json(second_page) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(2),
            cursor: Some(cursor),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("list second request page");
    let request = &second_page["requests"]
        .as_array()
        .expect("second request array")[0];
    assert_eq!(request["id"], "log-old");
    assert_eq!(
        request["error"],
        "provider 'provider' returned HTTP 502: upstream unavailable"
    );
}

fn api_key_record(name: &str) -> Record {
    Record::new().with("name", Field::Text(name.to_owned()))
}

/// Seeds one proxy row in the stored shape the name lookups read.
async fn seed_proxy(db: &crate::infra::storage::Database, proxy_id: &str, name: &str) {
    let now = crate::infra::db::utc_timestamp_now().expect("test timestamp");
    let proxy = Record::new()
        .with("id", Field::Text(proxy_id.to_owned()))
        .with("name", Field::Text(name.to_owned()))
        .with("strategy", Field::Text("priority".to_owned()))
        .with("enabled", Field::Bool(true))
        .with("created_at", Field::Text(now.clone()))
        .with("updated_at", Field::Text(now));
    let proxy_key = proxy_id.to_owned();
    db.write(move |transaction| transaction.put(Table::Proxies, &proxy_key, &proxy))
        .await
        .expect("seed proxy");
}

async fn seed_request_log_with_proxy(
    database: &TestDatabase,
    log_id: &str,
    created_at: &str,
    proxy_id: Option<&str>,
) {
    let mut record = request_log_record(log_id, created_at, None);
    record.insert(
        "proxy_id",
        proxy_id
            .map(|value| Field::Text(value.to_owned()))
            .unwrap_or(Field::Null),
    );
    let log_key = log_id.to_owned();
    let created_key = created_at.to_owned();
    database
        .db
        .write(move |transaction| {
            transaction.put(Table::RequestLogs, &log_key, &record)?;
            let index_key = crate::infra::db::request_log_index_key(&created_key, &log_key)?;
            transaction.put(Table::RequestLogIndex, &index_key, &log_key.clone())
        })
        .await
        .expect("seed request log with proxy");
}

#[tokio::test]
async fn request_history_rows_carry_the_proxy_id_and_its_name() {
    let database = TestDatabase::open().await;
    seed_proxy(&database.db, "px-hq", "HQ Exit").await;
    seed_request_log_with_proxy(
        &database,
        "log-proxied",
        "2026-09-15 07:11:00",
        Some("px-hq"),
    )
    .await;
    let state = AppState::new(database.config(), database.db.clone());
    let Json(page) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(10),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("list request page");
    let request = &page["requests"].as_array().expect("request array")[0];
    assert_eq!(request["proxy_id"], "px-hq");
    assert_eq!(request["proxy_name"], "HQ Exit");
}

#[tokio::test]
async fn request_history_rows_report_null_proxy_fields_for_a_deleted_proxy() {
    let database = TestDatabase::open().await;
    seed_request_log_with_proxy(
        &database,
        "log-deleted-proxy",
        "2026-09-15 07:12:00",
        Some("px-deleted"),
    )
    .await;
    seed_request_log_with_proxy(&database, "log-direct", "2026-09-15 07:13:00", None).await;
    let state = AppState::new(database.config(), database.db.clone());
    let Json(page) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(10),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("list request page");
    let rows = page["requests"].as_array().expect("request array");
    let deleted = rows
        .iter()
        .find(|row| row["id"] == "log-deleted-proxy")
        .expect("deleted-proxy row");
    assert_eq!(deleted["proxy_id"], "px-deleted");
    assert!(
        deleted["proxy_name"].is_null(),
        "a deleted proxy has no name to show: {deleted}"
    );
    let direct = rows
        .iter()
        .find(|row| row["id"] == "log-direct")
        .expect("direct row");
    assert!(direct["proxy_id"].is_null());
    assert!(direct["proxy_name"].is_null());
}

#[tokio::test]
async fn legacy_request_rows_without_a_proxy_field_decode_with_null_proxy_fields() {
    // `request_log_record` writes the pre-proxy stored shape: no
    // `proxy_id` field at all, like rows persisted by older builds.
    let database = TestDatabase::open().await;
    database
        .db
        .write(move |transaction| {
            transaction.put(
                Table::RequestLogs,
                "log-legacy",
                &request_log_record("log-legacy", "2026-09-15 07:14:00", None),
            )?;
            let index_key =
                crate::infra::db::request_log_index_key("2026-09-15 07:14:00", "log-legacy")?;
            transaction.put(Table::RequestLogIndex, &index_key, &"log-legacy".to_owned())
        })
        .await
        .expect("seed legacy request log");
    let state = AppState::new(database.config(), database.db.clone());
    let Json(page) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(10),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("list request page");
    let request = &page["requests"].as_array().expect("request array")[0];
    assert!(request["proxy_id"].is_null(), "{request}");
    assert!(request["proxy_name"].is_null(), "{request}");
}

#[tokio::test]
async fn finished_live_rows_carry_the_proxy_id_and_its_name() {
    use http_body_util::BodyExt;

    const PROXY_ID: &str = "px-live";
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    seed_proxy(&database.db, PROXY_ID, "Live Exit").await;
    // Subscribe before the request lifecycle starts so the started,
    // updated, and finished events are queued behind the snapshot.
    let response = request_events(
        State(state.admin.clone()),
        State(
            <std::sync::Arc<crate::state::RequestLiveRegistry> as axum::extract::FromRef<
                AppState,
            >>::from_ref(&state),
        ),
        State(
            <tokio::sync::watch::Sender<bool> as axum::extract::FromRef<AppState>>::from_ref(
                &state,
            ),
        ),
    )
    .await
    .expect("request live SSE response")
    .into_response();
    let live = <crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state)
        .begin_request_live(
            "request-live-proxy",
            "coding",
            "qwen3-max",
            "chat_completions",
            None,
        );
    let record = crate::state::RequestLogRecord {
        id: "log-live-proxy".to_owned(),
        request_id: "request-live-proxy".to_owned(),
        route_alias: "coding".to_owned(),
        route_id: None,
        provider_id: Some("provider".to_owned()),
        provider_credential_id: None,
        api_key_id: None,
        model: "qwen3-max".to_owned(),
        client_protocol: "chat_completions".to_owned(),
        upstream_protocol: Some("chat_completions".to_owned()),
        proxy_id: Some(PROXY_ID.to_owned()),
        status: 200,
        duration_ms: 10,
        input_tokens: None,
        output_tokens: None,
        cached_tokens: None,
        cache_input_tokens: None,
        reasoning_effort: None,
        cost_micro_usd: None,
        error: None,
    };
    live.update_log(&record);
    drop(live);

    let mut body = response.into_body();
    let mut frames = Vec::new();
    for _ in 0..4 {
        let frame = tokio::time::timeout(Duration::from_secs(1), body.frame())
            .await
            .expect("request live frame timeout")
            .expect("request live frame")
            .expect("valid request live SSE frame")
            .into_data()
            .expect("request live SSE data");
        frames.push(String::from_utf8_lossy(&frame).to_string());
    }
    drop(body);
    // Frames arrive in registry order: snapshot, started, updated, finished.
    let finished = frames
        .iter()
        .find(|frame| frame.contains("request-finished"))
        .expect("finished frame");
    assert!(finished.contains(r#""proxy_id":"px-live""#), "{finished}");
    assert!(
        finished.contains(r#""proxy_name":"Live Exit""#),
        "{finished}"
    );
    let started = frames
        .iter()
        .find(|frame| frame.contains("request-started"))
        .expect("started frame");
    assert!(
        started.contains(r#""proxy_id":null"#),
        "a started row does not know its proxy yet: {started}"
    );
}

#[tokio::test]
async fn request_live_rows_carry_the_api_key_name_instead_of_the_key_id() {
    use http_body_util::BodyExt;

    const KEY_ID: &str = "key-0b1204b4";
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    database
        .db
        .write(move |transaction| transaction.put(Table::ApiKeys, KEY_ID, &api_key_record("qwen")))
        .await
        .expect("seed API key");
    let live = <crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state)
        .begin_request_live(
            "request-live-1",
            "coding",
            "qwen3-max",
            "chat_completions",
            Some(KEY_ID),
        );
    let response = request_events(
        State(state.admin.clone()),
        State(
            <std::sync::Arc<crate::state::RequestLiveRegistry> as axum::extract::FromRef<
                AppState,
            >>::from_ref(&state),
        ),
        State(
            <tokio::sync::watch::Sender<bool> as axum::extract::FromRef<AppState>>::from_ref(
                &state,
            ),
        ),
    )
    .await
    .expect("request live SSE response")
    .into_response();
    let mut body = response.into_body();
    let frame = tokio::time::timeout(Duration::from_secs(1), body.frame())
        .await
        .expect("request live snapshot timeout")
        .expect("request live snapshot frame")
        .expect("valid request live SSE frame")
        .into_data()
        .expect("request live SSE data");
    let frame = String::from_utf8_lossy(&frame);
    assert!(frame.contains(r#""api_key_name":"qwen""#), "{frame}");
    // The id stays available for filtering; it is never presented as the
    // key's name.
    assert!(frame.contains(r#""api_key_id":"key-0b1204b4""#), "{frame}");
    drop(body);
    drop(live);
}

#[tokio::test]
async fn request_history_rows_do_not_use_a_deleted_key_id_as_the_name() {
    let database = TestDatabase::open().await;
    let record = request_log_record("log-deleted-key", "2026-09-15 07:10:00", None)
        .with("api_key_id", Field::Text("key-deleted".to_owned()));
    database
        .db
        .write(move |transaction| {
            transaction.put(Table::RequestLogs, "log-deleted-key", &record)?;
            let index_key =
                crate::infra::db::request_log_index_key("2026-09-15 07:10:00", "log-deleted-key")?;
            transaction.put(
                Table::RequestLogIndex,
                &index_key,
                &"log-deleted-key".to_owned(),
            )
        })
        .await
        .expect("seed request log");

    let state = AppState::new(database.config(), database.db.clone());
    let Json(page) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(1),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("list request page");
    let request = &page["requests"].as_array().expect("request array")[0];
    assert_eq!(request["api_key_id"], "key-deleted");
    assert!(request["api_key_name"].is_null(), "{request}");
}

#[tokio::test]
async fn api_key_name_lookup_reports_a_missing_key_as_unknown() {
    let database = TestDatabase::open().await;
    assert_eq!(
        lookup_request_api_key_name(&database.db, "missing-key").await,
        None
    );
    database
        .db
        .write(move |transaction| {
            transaction.put(Table::ApiKeys, "key-named", &api_key_record("qwen"))
        })
        .await
        .expect("seed API key");
    assert_eq!(
        lookup_request_api_key_name(&database.db, "key-named")
            .await
            .as_deref(),
        Some("qwen")
    );
    database
        .db
        .write(move |transaction| transaction.delete(Table::ApiKeys, "key-named").map(|_| ()))
        .await
        .expect("delete API key");
    assert_eq!(
        lookup_request_api_key_name(&database.db, "key-named").await,
        None
    );
}

#[tokio::test]
async fn deleting_request_logs_requires_a_step_up_proof() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let mut request = axum::http::Request::builder()
        .method("DELETE")
        .uri("/api/v1/admin/request-logs")
        .body(axum::body::Body::empty())
        .expect("request");
    request
        .extensions_mut()
        .insert(crate::state::AdminRequestContext {
            family_id: "family-a".to_owned(),
        });
    let rejected = delete_request_logs(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        request,
    )
    .await;
    assert!(rejected.is_err(), "session alone must not delete history");

    let proof = state
        .issue_admin_step_up_proof(
            "family-a".to_owned(),
            crate::state::AdminStepUpScope::RequestLogDeletion,
        )
        .await
        .expect("proof entropy");
    let mut request = axum::http::Request::builder()
        .method("DELETE")
        .uri("/api/v1/admin/request-logs")
        .header("x-exoroute-step-up", proof)
        .body(axum::body::Body::empty())
        .expect("request");
    request
        .extensions_mut()
        .insert(crate::state::AdminRequestContext {
            family_id: "family-a".to_owned(),
        });
    let accepted = delete_request_logs(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        request,
    )
    .await;
    let Json(payload) = accepted.expect("delete with proof");
    assert!(payload.get("deleted_count").is_some(), "{payload}");
    assert_eq!(
        payload["scope"],
        serde_json::json!([
            "request_logs",
            "usage",
            "provider_usage_meters",
            "statistics"
        ]),
        "the delete response must name the full clear scope: {payload}"
    );
}

/// Seeds one request log with configurable fields plus every index the
/// production writer maintains (time, descending time, per-API-key).
async fn seed_indexed_request_log(
    database: &TestDatabase,
    id: &str,
    created_at: &str,
    api_key_id: Option<&str>,
    model: &str,
    status: i64,
) {
    let mut record = request_log_record(id, created_at, None);
    record.insert(
        "api_key_id",
        api_key_id
            .map(|value| Field::Text(value.to_owned()))
            .unwrap_or(Field::Null),
    );
    record.insert("model", Field::Text(model.to_owned()));
    record.insert("status", Field::I64(status));
    let id_owned = id.to_owned();
    let created_owned = created_at.to_owned();
    let api_key_owned = api_key_id.map(str::to_owned);
    database
        .db
        .write(move |transaction| {
            transaction.put(Table::RequestLogs, &id_owned, &record)?;
            let time_key = crate::infra::db::request_log_index_key(&created_owned, &id_owned)?;
            transaction.put(Table::RequestLogIndex, &time_key, &id_owned)?;
            let desc_key = crate::infra::db::request_log_desc_index_key(&created_owned, &id_owned)?;
            transaction.put(Table::RequestLogIndex, &desc_key, &id_owned)?;
            if let Some(api_key_id) = api_key_owned.as_deref() {
                let per_key = crate::infra::db::request_log_api_key_index_key(
                    api_key_id,
                    &created_owned,
                    &id_owned,
                )?;
                transaction.put(Table::RequestLogIndex, &per_key, &id_owned)?;
            }
            Ok(())
        })
        .await
        .expect("seed indexed request log");
}

#[tokio::test]
async fn sparse_status_filter_finds_failures_beyond_the_newest_page() {
    // 60 successes newer than one old failure: a client-side filter over
    // the newest 50 rows would miss the failure entirely, while the
    // server filter must surface it as the only row.
    let database = TestDatabase::open().await;
    seed_indexed_request_log(
        &database,
        "log-fail-old",
        "2026-09-15 06:00:00",
        None,
        "mock-model",
        502,
    )
    .await;
    for i in 0..60 {
        seed_indexed_request_log(
            &database,
            &format!("log-ok-{i:02}"),
            &format!("2026-09-15 07:{:02}:00", 10 + i),
            None,
            "mock-model",
            200,
        )
        .await;
    }
    let state = AppState::new(database.config(), database.db.clone());
    let Json(page) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(50),
            status: Some("failure".to_owned()),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("list failures");
    let rows = page["requests"].as_array().expect("request array");
    assert_eq!(rows.len(), 1, "only the old failure matches: {page}");
    assert_eq!(rows[0]["id"], "log-fail-old");
    assert!(page["next_cursor"].is_null(), "no further failures: {page}");
}

#[tokio::test]
async fn api_key_filter_uses_the_per_key_index_and_paginates() {
    let database = TestDatabase::open().await;
    // Interleave the target key with noise from another key.
    for i in 0..5 {
        seed_indexed_request_log(
            &database,
            &format!("log-noise-{i}"),
            &format!("2026-09-15 07:0{i}:30"),
            Some("key-other"),
            "mock-model",
            200,
        )
        .await;
        seed_indexed_request_log(
            &database,
            &format!("log-mine-{i}"),
            &format!("2026-09-15 07:0{i}:15"),
            Some("key-mine"),
            "mock-model",
            200,
        )
        .await;
    }
    let state = AppState::new(database.config(), database.db.clone());
    let Json(first) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(2),
            api_key_id: Some("key-mine".to_owned()),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("first per-key page");
    let first_ids: Vec<&str> = first["requests"]
        .as_array()
        .expect("array")
        .iter()
        .map(|row| row["id"].as_str().expect("id"))
        .collect();
    assert_eq!(
        first_ids,
        ["log-mine-4", "log-mine-3"],
        "newest first within the key slice: {first}"
    );
    let cursor = first["next_cursor"].as_str().expect("cursor").to_owned();
    let Json(second) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(2),
            api_key_id: Some("key-mine".to_owned()),
            cursor: Some(cursor),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("second per-key page");
    let second_ids: Vec<&str> = second["requests"]
        .as_array()
        .expect("array")
        .iter()
        .map(|row| row["id"].as_str().expect("id"))
        .collect();
    assert_eq!(
        second_ids,
        ["log-mine-2", "log-mine-1"],
        "cursor continues inside the key slice: {second}"
    );
}

#[tokio::test]
async fn time_bounds_act_as_index_bounds() {
    let database = TestDatabase::open().await;
    seed_indexed_request_log(
        &database,
        "log-before",
        "2026-09-15 06:59:59",
        None,
        "mock-model",
        200,
    )
    .await;
    seed_indexed_request_log(
        &database,
        "log-at-after",
        "2026-09-15 07:00:00",
        None,
        "mock-model",
        200,
    )
    .await;
    seed_indexed_request_log(
        &database,
        "log-at-before",
        "2026-09-15 08:00:00",
        None,
        "mock-model",
        200,
    )
    .await;
    seed_indexed_request_log(
        &database,
        "log-after",
        "2026-09-15 08:00:01",
        None,
        "mock-model",
        200,
    )
    .await;
    let state = AppState::new(database.config(), database.db.clone());
    let Json(page) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(10),
            created_after: Some("2026-09-15T07:00:00Z".to_owned()),
            created_before: Some("2026-09-15T08:00:00Z".to_owned()),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("list bounded window");
    let ids: Vec<&str> = page["requests"]
        .as_array()
        .expect("array")
        .iter()
        .map(|row| row["id"].as_str().expect("id"))
        .collect();
    assert_eq!(
        ids,
        ["log-at-before", "log-at-after"],
        "both bounds are inclusive: {page}"
    );
}

#[tokio::test]
async fn orphan_index_entry_does_not_poison_the_page() {
    let database = TestDatabase::open().await;
    seed_indexed_request_log(
        &database,
        "log-good",
        "2026-09-15 07:00:00",
        None,
        "mock-model",
        200,
    )
    .await;
    // Orphan: index entry whose primary record was never written (or pruned).
    let orphan_key = crate::infra::db::request_log_index_key("2026-09-15 07:05:00", "log-ghost")
        .expect("orphan key");
    database
        .db
        .write(move |transaction| {
            transaction.put(Table::RequestLogIndex, &orphan_key, &"log-ghost".to_owned())
        })
        .await
        .expect("seed orphan index entry");
    let state = AppState::new(database.config(), database.db.clone());
    let Json(page) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(10),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("page must survive an orphan index entry");
    let ids: Vec<&str> = page["requests"]
        .as_array()
        .expect("array")
        .iter()
        .map(|row| row["id"].as_str().expect("id"))
        .collect();
    assert_eq!(
        ids,
        ["log-good"],
        "orphan skipped, good row returned: {page}"
    );
}

#[tokio::test]
async fn request_rows_do_not_leak_provider_credential_id() {
    let database = TestDatabase::open().await;
    let mut record = request_log_record("log-cred", "2026-09-15 07:00:00", None);
    record.insert(
        "provider_credential_id",
        Field::Text("cred-secret-1".to_owned()),
    );
    let index_key = crate::infra::db::request_log_index_key("2026-09-15 07:00:00", "log-cred")
        .expect("index key");
    database
        .db
        .write(move |transaction| {
            transaction.put(Table::RequestLogs, "log-cred", &record)?;
            transaction.put(Table::RequestLogIndex, &index_key, &"log-cred".to_owned())
        })
        .await
        .expect("seed credential-bearing log");
    let state = AppState::new(database.config(), database.db.clone());
    let Json(page) = list_requests(
        State(state.admin.clone()),
        Query(RequestLogQuery {
            limit: Some(10),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("list requests");
    let rendered = page.to_string();
    assert!(
        !rendered.contains("cred-secret-1"),
        "credential id must not reach the admin API: {page}"
    );
    assert!(
        !rendered.contains("provider_credential_id"),
        "field must be absent entirely: {page}"
    );
}
