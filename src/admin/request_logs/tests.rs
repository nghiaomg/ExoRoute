use super::*;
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
async fn request_history_filters_a_combo_by_stable_id_and_legacy_alias() {
    let database = TestDatabase::open().await;
    database
        .db
        .write(|transaction| {
            for (id, route_id, alias) in [
                ("after-rename", Some("combo"), "previous-alias"),
                ("legacy", None, "coding"),
                ("another-combo", Some("another"), "coding"),
                ("similar-alias", None, "coding-fast"),
            ] {
                let time = "2026-09-15 07:10:00";
                let mut log = request_log_record(id, time, None);
                log.insert("route_alias", Field::Text(alias.to_owned()));
                if let Some(route_id) = route_id {
                    log.insert("route_id", Field::Text(route_id.to_owned()));
                }
                transaction.put(Table::RequestLogs, id, &log)?;
                let index_key = crate::infra::db::request_log_index_key(time, id)?;
                transaction.put(Table::RequestLogIndex, &index_key, &id.to_owned())?;
            }
            Ok(())
        })
        .await
        .expect("seed combo request logs");

    let state = AppState::new(database.config(), database.db.clone());
    let Json(page) = list_requests(
        State(state.admin),
        Query(RequestLogQuery {
            limit: Some(6),
            route_id: Some("combo".to_owned()),
            route_alias: Some("coding".to_owned()),
            ..RequestLogQuery::default()
        }),
    )
    .await
    .expect("list combo requests");
    let mut ids = page["requests"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["id"].as_str().unwrap())
        .collect::<Vec<_>>();
    ids.sort_unstable();
    assert_eq!(ids, ["after-rename", "legacy"]);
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
    let live = state.begin_request_live(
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
        first_output_ms: None,
        records_attempt: true,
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
    let live = state.begin_request_live(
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
}

#[tokio::test]
async fn numbered_request_pages_count_matches_before_skipping_old_rows() {
    let database = TestDatabase::open().await;
    database
        .db
        .write(|txn| {
            for (id, time, error) in [
                ("older-failure", "2026-09-10 07:10:00", Some("timeout")),
                ("success", "2026-09-11 07:10:00", None),
                (
                    "newer-failure",
                    "2026-09-12 07:10:00",
                    Some("upstream error"),
                ),
            ] {
                txn.put(Table::RequestLogs, id, &request_log_record(id, time, error))?;
                txn.put(
                    Table::RequestLogIndex,
                    &crate::infra::db::request_log_index_key(time, id)?,
                    &id,
                )?;
            }
            txn.put(Table::Meta, "request_log_count", &3_i64)
        })
        .await
        .expect("seed retained requests");
    let state = AppState::new(database.config(), database.db.clone());
    let Json(page) = list_requests(
        State(state.admin),
        Query(RequestLogQuery {
            limit: Some(1),
            page: Some(2),
            status: Some("failure".to_owned()),
            client_protocol: Some("chat_completions".to_owned()),
            ..Default::default()
        }),
    )
    .await
    .expect("load filtered page two");
    assert_eq!(page["total"], 2);
    assert_eq!(page["page_count"], 2);
    assert_eq!(page["page"], 2);
    assert_eq!(page["requests"][0]["id"], "older-failure");
}

#[tokio::test]
async fn request_analysis_summarizes_only_the_requested_range() {
    let database = TestDatabase::open().await;
    let now = crate::infra::db::utc_timestamp_now().expect("timestamp");
    let recent = now.clone();
    database
        .db
        .write(move |transaction| {
            for (id, time, error, duration) in [
                ("ok", recent.as_str(), None, 10),
                ("slow", recent.as_str(), None, 900),
                ("first", recent.as_str(), Some("timeout after 30 s"), 50),
                ("second", recent.as_str(), Some("timeout after 45 s"), 60),
                ("old", "2000-01-01 00:00:00", Some("old failure"), 5),
            ] {
                let mut log = request_log_record(id, time, error);
                log.insert("duration_ms", Field::I64(duration));
                log.insert("cost_micro_usd", Field::I64(100));
                transaction.put(Table::RequestLogs, id, &log)?;
                let index_key = crate::infra::db::request_log_index_key(time, id)?;
                transaction.put(Table::RequestLogIndex, &index_key, &id.to_owned())?;
            }
            Ok(())
        })
        .await
        .expect("seed analysis logs");

    let state = AppState::new(database.config(), database.db.clone());
    let Json(body) = analyze_requests(State(state.admin), Query(AnalysisQuery::default()))
        .await
        .expect("request analysis");
    assert_eq!(body["requests"], 4);
    assert_eq!(body["failures"], 2);
    assert_eq!(body["duration_ms"]["p50"], 50);
    assert_eq!(body["duration_ms"]["p99"], 900);
    assert_eq!(body["first_output_ms"], Value::Null);
    assert_eq!(body["models"][0]["cost_micro_usd"], 400);
    assert_eq!(
        body["errors"],
        json!([{"status": 502, "message": "timeout after # s", "count": 2}])
    );
}

#[test]
fn error_shapes_drop_numbers_and_long_ids() {
    assert_eq!(
        error_shape("upstream 503 for req_8f3a91c2d4 after 12.5s"),
        "upstream # for # after #.#s"
    );
}

#[tokio::test]
async fn request_history_filters_by_latency_cost_and_failover() {
    let database = TestDatabase::open().await;
    database
        .db
        .write(|transaction| {
            let time = "2026-09-15 07:10:00";
            for (id, duration, cost, attempts) in [
                ("fast", 10, 5, 1),
                ("slow", 5_000, 5, 1),
                ("costly", 10, 900, 1),
                ("retried", 10, 5, 3),
            ] {
                let mut log = request_log_record(id, time, None);
                log.insert("duration_ms", Field::I64(duration));
                log.insert("cost_micro_usd", Field::I64(cost));
                log.insert("attempts", Field::I64(attempts));
                transaction.put(Table::RequestLogs, id, &log)?;
                let index_key = crate::infra::db::request_log_index_key(time, id)?;
                transaction.put(Table::RequestLogIndex, &index_key, &id.to_owned())?;
            }
            Ok(())
        })
        .await
        .expect("seed filter request logs");
    let state = AppState::new(database.config(), database.db.clone());
    for (query, expected) in [
        (
            RequestLogQuery {
                min_duration_ms: Some(1_000),
                ..RequestLogQuery::default()
            },
            "slow",
        ),
        (
            RequestLogQuery {
                min_cost_micro_usd: Some(100),
                ..RequestLogQuery::default()
            },
            "costly",
        ),
        (
            RequestLogQuery {
                failover: Some(true),
                ..RequestLogQuery::default()
            },
            "retried",
        ),
    ] {
        let Json(page) = list_requests(State(state.admin.clone()), Query(query))
            .await
            .expect("filtered request history");
        assert_eq!(page["requests"].as_array().map(Vec::len), Some(1));
        assert_eq!(page["requests"][0]["id"], expected);
    }
}
