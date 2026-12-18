use crate::admin::api_keys::export::{ExportFormat, ExportRange};
use crate::admin::api_keys::*;
use crate::infra::db;
use crate::infra::storage::{Field, Record, Table};
use crate::security::api_key_scope::ApiKeyScope;
use std::{collections::HashSet, fs};

async fn step_up_context(
    state: &crate::state::AppState,
) -> (
    Option<axum::Extension<crate::state::AdminRequestContext>>,
    axum::http::HeaderMap,
) {
    let proof = state
        .admin
        .issue_admin_step_up_proof(
            "test-family".into(),
            crate::state::AdminStepUpScope::ApiKeyManagement,
        )
        .await
        .expect("issue proof");
    let mut headers = axum::http::HeaderMap::new();
    headers.insert("x-exoroute-step-up", proof.parse().expect("proof header"));
    (
        Some(axum::Extension(crate::state::AdminRequestContext {
            family_id: "test-family".into(),
        })),
        headers,
    )
}

fn no_step_up() -> (
    Option<axum::Extension<crate::state::AdminRequestContext>>,
    axum::http::HeaderMap,
) {
    (None, axum::http::HeaderMap::new())
}

#[tokio::test]
async fn api_key_pages_are_bounded_stable_and_searchable() {
    let path = std::env::temp_dir().join(format!("exoroute-api-keys-{}", uuid::Uuid::new_v4()));
    let database = db::connect(&path)
        .await
        .expect("open LMDB test environment");
    database
        .write(move |transaction| {
            for index in 0..137 {
                let id = format!("id-{index:03}");
                let name = format!("service-{index:03}");
                let created_at = "2026-09-13 12:00:00";
                let record = Record::new()
                    .with("id", Field::Text(id.clone()))
                    .with("name", Field::Text(name))
                    .with("enabled", Field::Bool(true))
                    .with("created_at", Field::Text(created_at.to_owned()))
                    .with("last_used_at", Field::Null)
                    .with("request_count", Field::I64(index))
                    .with("request_count_generation", Field::I64(0))
                    .with("token_hash", Field::Bytes(vec![index as u8]));
                transaction.put(Table::ApiKeys, &id, &record)?;
                transaction.put(
                    Table::ApiKeyIndex,
                    &api_key_index_key(created_at, &id)?,
                    &id,
                )?;
            }
            Ok(())
        })
        .await
        .expect("seed API keys");

    let mut cursor = None;
    let mut ids = HashSet::new();
    loop {
        let page_cursor = cursor
            .as_deref()
            .map(decode_api_key_cursor)
            .transpose()
            .expect("decode next cursor");
        let (rows, next) = query_api_key_page(&database, None, page_cursor.as_ref(), 50)
            .await
            .expect("fetch bounded page");
        assert!(rows.len() <= 50);
        for row in rows {
            assert!(ids.insert(row.text("id").expect("API key id").to_owned()));
        }
        cursor = next;
        if cursor.is_none() {
            break;
        }
    }
    assert_eq!(ids.len(), 137);

    let (matches, next) = query_api_key_page(&database, Some("%service-120%"), None, 50)
        .await
        .expect("literal wildcard search");
    assert!(matches.is_empty());
    assert!(next.is_none());
    let (matches, _) = query_api_key_page(&database, Some("service-120"), None, 50)
        .await
        .expect("search API keys");
    assert_eq!(matches.len(), 1);

    drop(database);
    let _ = fs::remove_dir_all(path);
}

#[test]
fn api_key_cursor_rejects_malformed_values() {
    assert!(decode_api_key_cursor("not-a-cursor").is_err());
    let cursor = encode_api_key_cursor("2026-09-13 12:00:00", "id-1");
    let decoded = decode_api_key_cursor(&cursor).expect("round-trip cursor");
    assert_eq!(decoded.created_at, "2026-09-13 12:00:00");
    assert_eq!(decoded.id, "id-1");
}

#[test]
fn api_key_json_reports_a_corrupt_scope_as_invalid_and_restricted() {
    let record = Record::new()
        .with("id", Field::Text("key-1".to_owned()))
        .with("name", Field::Text("Key".to_owned()))
        .with("enabled", Field::Bool(true))
        .with("created_at", Field::Text("2026-09-13 12:00:00".to_owned()))
        .with("last_used_at", Field::Null)
        .with("allowed_models", Field::Text("{".to_owned()));
    let payload = api_key_json(&record, 3, 0).expect("serialize API key");
    assert_eq!(payload["scope_valid"], json!(false));
    assert_eq!(payload["scope_restricted"], json!(true));
    assert_eq!(payload["allowed_models"], Value::Null);
    assert_eq!(payload["request_count"], json!(3));
}

#[test]
fn api_key_request_count_resets_with_the_statistics_generation() {
    let record = Record::new()
        .with("request_count", Field::I64(9))
        .with("request_count_generation", Field::I64(2));
    assert_eq!(
        api_key_request_count(&record, 2).expect("current generation"),
        9
    );
    assert_eq!(
        api_key_request_count(&record, 3).expect("stale generation"),
        0
    );
}

#[tokio::test]
async fn create_and_update_validate_and_persist_the_access_scope() {
    let database = crate::support::test_support::TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    crate::support::test_support::seed_provider(
        &database.db,
        crate::support::test_support::ProviderSeed {
            id: "provider-a",
            name: "Provider A",
            base_url: "http://127.0.0.1:9/v1",
            adapter_id: "generic",
            auth_type: "none",
            model_prefix: "mock-a",
            preferred_protocol: "chat_completions",
            supported_protocols: &["chat_completions"],
        },
    )
    .await
    .expect("seed provider");

    let (step_ctx, step_headers) = step_up_context(&state).await;
    let created_response = create_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        step_ctx,
        step_headers,
        Json(ApiKeyInput {
            name: "scoped".to_owned(),
            allowed_provider_ids: Some(vec![" provider-a ".to_owned(), "provider-a".to_owned()]),
            allowed_models: Some(vec![" coding ".to_owned(), "gpt-4*".to_owned()]),
            max_cost_micro_usd: None,
            expires_at: None,
        }),
    )
    .await
    .expect("create scoped key");
    let created = {
        let bytes = axum::body::to_bytes(created_response.into_body(), 65_536)
            .await
            .expect("create body");
        serde_json::from_slice::<serde_json::Value>(&bytes).expect("create json")
    };
    let id = created["id"].as_str().expect("created id").to_owned();
    assert_eq!(created["allowed_provider_ids"], json!(["provider-a"]));
    assert_eq!(created["allowed_models"], json!(["coding", "gpt-4*"]));
    assert_eq!(created["scope_restricted"], json!(true));
    assert_eq!(created["scope_valid"], json!(true));

    let stored = database
        .db
        .read({
            let id = id.clone();
            move |transaction| transaction.get::<Record>(Table::ApiKeys, &id)
        })
        .await
        .expect("read stored key")
        .expect("stored key exists");
    let scope = ApiKeyScope::from_record(&stored).expect("stored scope parses");
    assert_eq!(scope.allowed_provider_ids(), ["provider-a"]);
    assert_eq!(scope.stored_model_rules(), ["coding", "gpt-4*"]);

    let (step_ctx, step_headers) = step_up_context(&state).await;
    let updated = update_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        step_ctx,
        step_headers,
        Path(id.clone()),
        Json(ApiKeyUpdateInput {
            name: None,
            enabled: Some(false),
            allowed_provider_ids: Some(Vec::new()),
            allowed_models: Some(vec!["coding".to_owned()]),
            max_cost_micro_usd: None,
            expires_at: None,
        }),
    )
    .await
    .expect("update scope")
    .0;
    assert_eq!(updated["enabled"], json!(false));
    assert_eq!(updated["scope_restricted"], json!(true));
    assert_eq!(updated["allowed_provider_ids"], json!([]));
    assert_eq!(updated["allowed_models"], json!(["coding"]));

    // A partial scope update could silently drop a restriction.
    let (step_ctx, step_headers) = step_up_context(&state).await;
    let error = update_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        step_ctx,
        step_headers,
        Path(id.clone()),
        Json(ApiKeyUpdateInput {
            name: None,
            enabled: None,
            allowed_provider_ids: Some(Vec::new()),
            allowed_models: None,
            max_cost_micro_usd: None,
            expires_at: None,
        }),
    )
    .await
    .expect_err("partial scope update is rejected");
    assert_eq!(error.0, StatusCode::BAD_REQUEST);

    let (step_ctx, step_headers) = step_up_context(&state).await;
    let missing = update_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        step_ctx,
        step_headers,
        Path("missing-key".to_owned()),
        Json(ApiKeyUpdateInput {
            name: Some("renamed".to_owned()),
            enabled: None,
            allowed_provider_ids: None,
            allowed_models: None,
            max_cost_micro_usd: None,
            expires_at: None,
        }),
    )
    .await
    .expect_err("unknown key is rejected");
    assert_eq!(missing.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn create_rejects_unknown_providers_and_malformed_model_rules() {
    let database = crate::support::test_support::TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let (step_ctx, step_headers) = step_up_context(&state).await;
    let unknown_provider = create_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        step_ctx,
        step_headers,
        Json(ApiKeyInput {
            name: "unknown".to_owned(),
            allowed_provider_ids: Some(vec!["missing-provider".to_owned()]),
            allowed_models: None,
            max_cost_micro_usd: None,
            expires_at: None,
        }),
    )
    .await
    .expect_err("unknown provider is rejected");
    assert_eq!(unknown_provider.0, StatusCode::BAD_REQUEST);
    assert_eq!(
        unknown_provider.1.0["error"]["message"],
        json!("provider 'missing-provider' does not exist")
    );

    let (step_ctx, step_headers) = step_up_context(&state).await;
    let malformed_rule = create_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        step_ctx,
        step_headers,
        Json(ApiKeyInput {
            name: "malformed".to_owned(),
            allowed_provider_ids: None,
            allowed_models: Some(vec!["gp*t".to_owned()]),
            max_cost_micro_usd: None,
            expires_at: None,
        }),
    )
    .await
    .expect_err("malformed model rule is rejected");
    assert_eq!(malformed_rule.0, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn deleting_an_api_key_cascades_across_more_than_1000_stream_runs() {
    let fixture = crate::support::test_support::TestDatabase::open().await;
    let state = crate::state::AppState::new(fixture.config(), fixture.db.clone());
    let key_id = "key-with-many-runs";
    const RUNS: usize = 1_050;
    const BYTES: i64 = 8;
    fixture
        .db
        .write(move |transaction| {
            transaction.put(
                Table::ApiKeys,
                key_id,
                &Record::new()
                    .with("id", Field::Text(key_id.to_owned()))
                    .with("name", Field::Text("many runs".to_owned()))
                    .with("enabled", Field::Bool(true))
                    .with("created_at", Field::Text("2026-01-01 00:00:00".to_owned()))
                    .with("token_hash", Field::Bytes(vec![7; 32]))
                    .with("request_count", Field::I64(0))
                    .with("request_count_generation", Field::I64(0)),
            )?;
            transaction.put(
                Table::ApiKeyIndex,
                &api_key_index_key("2026-01-01 00:00:00", key_id)?,
                &key_id.to_owned(),
            )?;
            transaction.put(
                Table::ApiKeyTokenIndex,
                &api_key_token_index_key(&[7; 32]),
                &key_id.to_owned(),
            )?;
            for index in 0..RUNS {
                let run_id = format!("cascade-{index:04}");
                transaction.put(
                    Table::StreamRuns,
                    &run_id,
                    &Record::new()
                        .with("id", Field::Text(run_id.clone()))
                        .with("api_key_id", Field::Text(key_id.to_owned()))
                        .with("status", Field::Text("completed".to_owned()))
                        .with("created_at", Field::Text("2026-01-01 00:00:00".to_owned()))
                        .with("latest_sequence", Field::I64(1))
                        .with("retained_through", Field::I64(1))
                        .with("retained_bytes", Field::I64(BYTES))
                        .with("replay_complete", Field::Bool(true))
                        .with("error", Field::Null)
                        .with("finished_at", Field::Text("2026-01-01 00:00:00".to_owned())),
                )?;
                transaction.put(
                    Table::StreamEvents,
                    &format!("{run_id}/00000000000000000001"),
                    &Record::new()
                        .with("sequence", Field::I64(1))
                        .with("payload", Field::Bytes(vec![0; 8])),
                )?;
                transaction.put(
                    Table::StreamRunApiKeyIndex,
                    &format!("{key_id}/{run_id}"),
                    &run_id.to_owned(),
                )?;
            }
            crate::infra::db::set_stream_retained_bytes(
                transaction,
                i64::try_from(RUNS).unwrap() * BYTES,
            )
        })
        .await
        .expect("seed stream runs for cascade");

    let (step_ctx, step_headers) = step_up_context(&state).await;
    let response = delete_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        step_ctx,
        step_headers,
        axum::extract::Path(key_id.to_owned()),
    )
    .await
    .expect("delete API key");
    assert_eq!(response["ok"], json!(true));

    let (runs, events, indexes, counter) = fixture
        .db
        .read(|transaction| {
            Ok((
                transaction
                    .scan_prefix::<Record>(Table::StreamRuns, "cascade-", RUNS + 10)?
                    .len(),
                transaction
                    .scan_prefix::<Record>(Table::StreamEvents, "cascade-", RUNS + 10)?
                    .len(),
                transaction
                    .scan_prefix::<String>(
                        Table::StreamRunApiKeyIndex,
                        "key-with-many-runs/",
                        RUNS + 10,
                    )?
                    .len(),
                transaction
                    .get::<i64>(Table::Meta, db::STREAM_RETAINED_BYTES_KEY)?
                    .unwrap_or(0),
            ))
        })
        .await
        .expect("verify cascade");
    assert_eq!(runs, 0, "no orphaned stream runs remain");
    assert_eq!(events, 0, "no orphaned stream events remain");
    assert_eq!(indexes, 0, "no orphaned stream index rows remain");
    assert_eq!(counter, 0, "retained-byte counter was decremented");
}

#[tokio::test]
async fn list_api_keys_aggregates_page_metrics_without_cross_key_leakage() {
    let fixture = crate::support::test_support::TestDatabase::open().await;
    let state = AppState::new(fixture.config(), fixture.db.clone());
    for (id, name, cost) in [
        ("key-a", "Alpha", Some(100_i64)),
        ("key-b", "Beta", Some(900_i64)),
    ] {
        let key = id.to_owned();
        let key_name = name.to_owned();
        fixture
            .db
            .write(move |transaction| {
                let created_at = "2026-01-01 00:00:00";
                let record = Record::new()
                    .with("id", Field::Text(key.clone()))
                    .with("name", Field::Text(key_name.clone()))
                    .with("enabled", Field::Bool(true))
                    .with("created_at", Field::Text(created_at.to_owned()))
                    .with("last_used_at", Field::Null)
                    .with("request_count", Field::I64(1))
                    .with("request_count_generation", Field::I64(0))
                    .with("token_hash", Field::Bytes(vec![key.as_bytes()[0]; 32]));
                transaction.put(Table::ApiKeys, &key, &record)?;
                transaction.put(
                    Table::ApiKeyIndex,
                    &api_key_index_key(created_at, &key)?,
                    &key,
                )?;
                Ok(())
            })
            .await
            .expect("seed API key");
        let mut request = usage_log(&format!("list-{id}"), id, "model-a");
        request.cost_micro_usd = cost;
        state.enqueue_request_log(request);
    }
    state
        .telemetry()
        .flush()
        .await
        .expect("persist list test logs");

    let response = list_api_keys(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        Query(ApiKeyPageQuery {
            cursor: None,
            limit: Some(50),
            q: None,
            range: None,
        }),
    )
    .await
    .expect("list keys");
    let payload = response.0;
    let keys = payload["api_keys"].as_array().expect("keys array");
    let alpha = keys
        .iter()
        .find(|key| key["id"] == "key-a")
        .expect("alpha key");
    let beta = keys
        .iter()
        .find(|key| key["id"] == "key-b")
        .expect("beta key");
    assert_eq!(alpha["spent_cost_micro_usd"], json!(100));
    assert_eq!(beta["spent_cost_micro_usd"], json!(900));
    for key in [alpha, beta] {
        assert!(key["max_cost_micro_usd"].is_null());
        assert!(key["expires_at"].is_null());
        assert!(key["last_used_at"].is_null());
        assert_eq!(key["request_count"], json!(1));
        assert_eq!(key["allowed_provider_ids"], json!([]));
        assert_eq!(key["allowed_models"], json!([]));
        assert_eq!(key["scope_valid"], json!(true));
    }
}

#[tokio::test]
async fn create_update_validate_and_expose_budget_and_expiry_fields() {
    let database = crate::support::test_support::TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());

    let (step_ctx, step_headers) = step_up_context(&state).await;
    let bad = create_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        step_ctx,
        step_headers,
        Json(ApiKeyInput {
            name: "bad-expiry".to_owned(),
            allowed_provider_ids: None,
            allowed_models: None,
            max_cost_micro_usd: None,
            expires_at: Some("not-a-date".to_owned()),
        }),
    )
    .await
    .expect_err("malformed expiry");
    assert_eq!(bad.0, StatusCode::BAD_REQUEST);

    let created = {
        let (step_ctx, step_headers) = step_up_context(&state).await;
        let response = create_api_key(
            State(state.admin.clone()),
            State(state.telemetry_handle()),
            step_ctx,
            step_headers,
            Json(ApiKeyInput {
                name: "budgeted".to_owned(),
                allowed_provider_ids: None,
                allowed_models: None,
                max_cost_micro_usd: Some(1_000_000),
                expires_at: Some("2099-01-01T00:00:00Z".to_owned()),
            }),
        )
        .await
        .expect("create budgeted key");
        let bytes = axum::body::to_bytes(response.into_body(), 65_536)
            .await
            .expect("create body");
        serde_json::from_slice::<serde_json::Value>(&bytes).expect("create json")
    };
    assert_eq!(created["max_cost_micro_usd"], json!(1_000_000));
    assert_eq!(created["spent_cost_micro_usd"], json!(0));
    assert_eq!(created["expires_at"], json!("2099-01-01T00:00:00Z"));

    let id = created["id"].as_str().expect("key id").to_owned();
    let (step_ctx, step_headers) = step_up_context(&state).await;
    let bad_cap = update_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        step_ctx,
        step_headers,
        Path(id.clone()),
        Json(ApiKeyUpdateInput {
            name: None,
            enabled: None,
            allowed_provider_ids: None,
            allowed_models: None,
            max_cost_micro_usd: Some(Some(0)),
            expires_at: None,
        }),
    )
    .await
    .expect_err("zero cap is rejected");
    assert_eq!(bad_cap.0, StatusCode::BAD_REQUEST);

    let (step_ctx, step_headers) = step_up_context(&state).await;
    let Json(updated) = update_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        step_ctx,
        step_headers,
        Path(id.clone()),
        Json(ApiKeyUpdateInput {
            name: None,
            enabled: None,
            allowed_provider_ids: None,
            allowed_models: None,
            max_cost_micro_usd: Some(None),
            expires_at: Some(None),
        }),
    )
    .await
    .expect("clear budget and expiry");
    assert!(updated["max_cost_micro_usd"].is_null());
    assert!(updated["expires_at"].is_null());
    assert!(updated["spent_cost_micro_usd"].is_number());
}

fn usage_log(id: &str, key_id: &str, model: &str) -> crate::state::RequestLogRecord {
    crate::state::RequestLogRecord {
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
        input_tokens: Some(10),
        output_tokens: Some(5),
        cached_tokens: None,
        cache_input_tokens: None,
        reasoning_effort: None,
        cost_micro_usd: Some(250),
        error: None,
    }
}

#[tokio::test]
async fn usage_export_is_scoped_and_has_download_headers() {
    let database = crate::support::test_support::TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    crate::support::test_support::seed_api_key(&database.db, "key-a", "Key A", "exo_aaaa")
        .await
        .expect("seed key a");
    crate::support::test_support::seed_api_key(&database.db, "key-b", "Key B", "exo_bbbb")
        .await
        .expect("seed key b");
    state.enqueue_request_log(usage_log("log-a", "key-a", "model-a"));
    state.enqueue_request_log(usage_log("log-b", "key-b", "secret-model-b"));
    state.telemetry().flush().await.expect("flush telemetry");

    let csv = export_api_key_usage(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        Path("key-a".to_owned()),
        Query(ExportQuery {
            format: ExportFormat::Csv,
            range: ExportRange::SevenDays,
            cursor: None,
        }),
    )
    .await;
    assert_eq!(csv.status(), StatusCode::OK);
    assert_eq!(
        csv.headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok()),
        Some("text/csv; charset=utf-8")
    );
    let disposition = csv
        .headers()
        .get(header::CONTENT_DISPOSITION)
        .and_then(|v| v.to_str().ok())
        .expect("content disposition");
    assert!(disposition.contains("exoroute-usage-key-a-7d.csv"));
    let body = axum::body::to_bytes(csv.into_body(), 64 * 1024)
        .await
        .expect("csv body");
    let text = String::from_utf8(body.to_vec()).expect("utf8 csv");
    assert!(text.contains("timestamp,model,provider,status_code,input_tokens,output_tokens,cached_tokens,latency_ms,cost_micro_usd"));
    assert!(text.contains("model-a"));
    assert!(!text.contains("secret-model-b"));

    let json_response = export_api_key_usage(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        Path("key-a".to_owned()),
        Query(ExportQuery {
            format: ExportFormat::Json,
            range: ExportRange::ThirtyDays,
            cursor: None,
        }),
    )
    .await;
    assert_eq!(json_response.status(), StatusCode::OK);
    let body = axum::body::to_bytes(json_response.into_body(), 64 * 1024)
        .await
        .expect("json body");
    let payload: serde_json::Value = serde_json::from_slice(&body).expect("JSON payload");
    assert_eq!(payload["key"]["id"], json!("key-a"));
    assert_eq!(payload["range"], json!("30d"));
    assert_eq!(payload["requests"].as_array().map(Vec::len), Some(1));
    drop(database);
}

#[tokio::test]
async fn missing_step_up_proof_blocks_key_creation() {
    let database = crate::support::test_support::TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let (ctx, headers) = no_step_up();
    let error = create_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        ctx,
        headers,
        Json(ApiKeyInput {
            name: "blocked".to_owned(),
            allowed_provider_ids: None,
            allowed_models: None,
            max_cost_micro_usd: None,
            expires_at: None,
        }),
    )
    .await
    .expect_err("creation without step-up proof must be rejected");
    assert_eq!(error.0, StatusCode::FORBIDDEN);
    assert_eq!(error.1.0["error"]["code"], "admin_reauth_required");

    // The second use of one proof must also fail: proofs are single-use.
    let (ctx2, headers2) = step_up_context(&state).await;
    create_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        ctx2.clone(),
        headers2.clone(),
        Json(ApiKeyInput {
            name: "allowed-once".to_owned(),
            allowed_provider_ids: None,
            allowed_models: None,
            max_cost_micro_usd: None,
            expires_at: None,
        }),
    )
    .await
    .expect("creation with a fresh proof");
    let replay = create_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        ctx2,
        headers2,
        Json(ApiKeyInput {
            name: "replay".to_owned(),
            allowed_provider_ids: None,
            allowed_models: None,
            max_cost_micro_usd: None,
            expires_at: None,
        }),
    )
    .await
    .expect_err("proof replay must be rejected");
    assert_eq!(replay.0, StatusCode::FORBIDDEN);
}
