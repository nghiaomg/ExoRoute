//! Provider model catalog tests: import versus manual model sources.

use super::deletion::{ProviderDeletionStep, provider_deletion_step};
use super::models_list::{ProviderModelPageQuery, list_provider_models, search_provider_models};
use super::models_manual::{ManualProviderModelInput, add_manual_provider_model};
use super::models_store::{ProviderModelSource, prune_stale_models, store_provider_models};
use super::*;
use crate::infra::db::stores::ProviderReadStore;
use crate::infra::storage::{Field, Record, Table};
use crate::support::test_support::{ProviderSeed, TestDatabase, seed_provider, seed_route};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde_json::json;

async fn seed_test_provider(database: &TestDatabase, adapter_id: &'static str) -> AppState {
    seed_provider(
        &database.db,
        ProviderSeed {
            id: "provider",
            name: "Mock provider",
            base_url: "https://provider.example/v1",
            adapter_id,
            auth_type: "bearer",
            model_prefix: "mock",
            preferred_protocol: "chat_completions",
            supported_protocols: &["chat_completions"],
        },
    )
    .await
    .expect("seed provider");
    AppState::new(database.config(), database.db.clone())
}

#[tokio::test]
async fn only_custom_providers_can_be_deleted() {
    for (adapter_id, expected) in [
        (
            crate::provider_adapters::OPENAI_ADAPTER_ID,
            StatusCode::FORBIDDEN,
        ),
        (crate::provider_adapters::GENERIC_ADAPTER_ID, StatusCode::OK),
        ("freebuff", StatusCode::OK),
    ] {
        let database = TestDatabase::open().await;
        let state = seed_test_provider(&database, adapter_id).await;
        let response = delete_provider(
            State(state.admin.clone()),
            State(state.gates.clone()),
            Path("provider".into()),
        )
        .await;
        assert_eq!(
            response.err().map_or(StatusCode::OK, |(status, _)| status),
            expected
        );
    }
}

#[tokio::test]
async fn providers_with_unregistered_adapters_are_retired_and_removed() {
    let database = TestDatabase::open().await;
    let state = seed_test_provider(&database, "freebuff").await;
    let retired = retire_unregistered_provider_adapters(&database.db)
        .await
        .expect("retire unregistered adapters");
    assert_eq!(retired, 1);
    let marked = database
        .db
        .read(|transaction| transaction.provider_record("provider"))
        .await
        .expect("read provider")
        .expect("provider row");
    assert!(matches!(marked.field("deleting"), Some(Field::Bool(true))));
    assert!(matches!(marked.field("enabled"), Some(Field::Bool(false))));
    while let ProviderDeletionStep::InProgress =
        provider_deletion_step(&database.db, "provider".to_owned())
            .await
            .expect("drain provider deletion")
    {}
    let remaining = database
        .db
        .read(|transaction| transaction.provider_record("provider"))
        .await
        .expect("read provider after deletion");
    assert!(remaining.is_none());
    assert_eq!(
        retire_unregistered_provider_adapters(&database.db)
            .await
            .expect("second sweep"),
        0
    );
    drop(state);
}

fn model_names(models: &[&str]) -> Vec<String> {
    models.iter().map(|model| (*model).to_owned()).collect()
}

async fn stored_catalog(state: &AppState) -> (Vec<String>, Vec<String>) {
    let Json(value) = list_provider_models(
        State(state.admin.clone()),
        Path("provider".to_owned()),
        Query(ProviderModelPageQuery::default()),
    )
    .await
    .expect("list provider models");
    let models = value["models"]
        .as_array()
        .expect("models array")
        .iter()
        .map(|model| model.as_str().expect("model name").to_owned())
        .collect::<Vec<_>>();
    let manual = value["manual_models"]
        .as_array()
        .expect("manual models array")
        .iter()
        .map(|model| model.as_str().expect("manual model name").to_owned())
        .collect::<Vec<_>>();
    (models, manual)
}

async fn save_manual_model(state: &AppState, model: &str) {
    let Json(value) = add_manual_provider_model(
        State(state.admin.clone()),
        Path("provider".to_owned()),
        Json(ManualProviderModelInput {
            model: model.to_owned(),
        }),
    )
    .await
    .expect("save a manual model");
    assert_eq!(value["source"], "manual");
    assert_eq!(value["saved"], true);
}

async fn import_models(state: &AppState, models: &[&str], authoritative: bool) -> usize {
    store_provider_models(
        state.db(),
        "provider",
        &model_names(models),
        &std::collections::BTreeMap::new(),
        ProviderModelSource::Import,
        authoritative,
    )
    .await
    .expect("store imported models")
    .manual_kept
}

#[tokio::test]
async fn authoritative_import_replaces_imported_models_and_keeps_manual_models() {
    let database = TestDatabase::open().await;
    let state = seed_test_provider(&database, crate::provider_adapters::GENERIC_ADAPTER_ID).await;

    assert_eq!(
        import_models(&state, &["model-a", "model-b"], true).await,
        0
    );
    assert_eq!(
        import_models(&state, &["model-a", "model-b"], true).await,
        0
    );

    save_manual_model(&state, "model-b").await;
    save_manual_model(&state, "model-c").await;

    let (models, manual) = stored_catalog(&state).await;
    assert_eq!(models, model_names(&["model-a", "model-b", "model-c"]));
    assert_eq!(manual, model_names(&["model-b", "model-c"]));

    // The provider now reports model-a and model-d only: the stale imported
    // row goes away, while both manual rows are reported as kept.
    let manual_kept = import_models(&state, &["model-a", "model-d"], true).await;
    assert_eq!(manual_kept, 2);

    let (models, manual) = stored_catalog(&state).await;
    assert_eq!(
        models,
        model_names(&["model-a", "model-b", "model-c", "model-d"])
    );
    assert_eq!(manual, model_names(&["model-b", "model-c"]));
}

#[tokio::test]
async fn authoritative_import_drops_stale_imported_models() {
    let database = TestDatabase::open().await;
    let state = seed_test_provider(&database, crate::provider_adapters::GENERIC_ADAPTER_ID).await;

    import_models(&state, &["model-a", "model-retired"], true).await;
    assert_eq!(import_models(&state, &["model-a"], true).await, 0);

    let (models, manual) = stored_catalog(&state).await;
    assert_eq!(models, model_names(&["model-a"]));
    assert!(manual.is_empty());
}

#[tokio::test]
async fn non_authoritative_store_only_adds_models() {
    let database = TestDatabase::open().await;
    let state = seed_test_provider(&database, crate::provider_adapters::GENERIC_ADAPTER_ID).await;

    import_models(&state, &["model-a", "model-b"], true).await;
    assert_eq!(
        import_models(&state, &["model-c"], false).await,
        0,
        "a merged import never prunes, so it reports no kept manual rows"
    );

    let (models, manual) = stored_catalog(&state).await;
    assert_eq!(models, model_names(&["model-a", "model-b", "model-c"]));
    assert!(manual.is_empty());
}

#[tokio::test]
async fn catalog_rows_written_without_a_source_are_still_imported() {
    let database = TestDatabase::open().await;
    let state = seed_test_provider(&database, crate::provider_adapters::GENERIC_ADAPTER_ID).await;

    // A row written by an earlier release carries no source field.
    let provider_id = "provider".to_owned();
    let primary_key =
        crate::infra::db::provider_model_key(&provider_id, "legacy-model").expect("model key");
    let order_key = crate::infra::db::provider_model_index_key(&provider_id, "legacy-model")
        .expect("model index key");
    database
        .db
        .write(move |transaction| {
            transaction.put(
                Table::ProviderModels,
                &primary_key,
                &Record::new()
                    .with("provider_id", Field::Text("provider".to_owned()))
                    .with("model", Field::Text("legacy-model".to_owned()))
                    .with("upstream_protocol", Field::Null),
            )?;
            transaction.put(
                Table::ProviderModelIndex,
                &order_key,
                &"legacy-model".to_owned(),
            )
        })
        .await
        .expect("write legacy model row");

    import_models(&state, &["model-a"], true).await;

    let (models, manual) = stored_catalog(&state).await;
    assert_eq!(models, model_names(&["model-a"]));
    assert!(
        manual.is_empty(),
        "rows without a source must be treated as imported"
    );
}

#[tokio::test]
async fn stale_pruning_keeps_manual_and_combo_referenced_models() {
    let database = TestDatabase::open().await;
    let state =
        seed_test_provider(&database, crate::provider_adapters::ANTIGRAVITY_ADAPTER_ID).await;

    import_models(
        &state,
        &["MODEL_PLACEHOLDER_M26", "model-a", "model-referenced"],
        false,
    )
    .await;
    save_manual_model(&state, "model-manual").await;
    seed_route(
        &database.db,
        "coding",
        "Coding",
        &["chat_completions"],
        &[("provider", "model-referenced", "chat_completions", 0)],
    )
    .await
    .expect("seed route target");

    let pruned = prune_stale_models(state.db(), "provider", &model_names(&["model-a"]))
        .await
        .expect("prune stale models");
    assert_eq!(pruned, model_names(&["MODEL_PLACEHOLDER_M26"]));

    let (models, manual) = stored_catalog(&state).await;
    assert_eq!(
        models,
        model_names(&["model-a", "model-manual", "model-referenced"])
    );
    assert_eq!(manual, model_names(&["model-manual"]));
}

#[tokio::test]
async fn obsolete_but_well_formed_imported_models_are_pruned_from_live_catalog() {
    let database = TestDatabase::open().await;
    let state =
        seed_test_provider(&database, crate::provider_adapters::ANTIGRAVITY_ADAPTER_ID).await;

    import_models(
        &state,
        &[
            "gemini-3.6-flash-tiered",
            "gemini-4.0-flash",
            "model-referenced",
        ],
        false,
    )
    .await;
    save_manual_model(&state, "model-manual").await;
    seed_route(
        &database.db,
        "coding",
        "Coding",
        &["chat_completions"],
        &[("provider", "model-referenced", "chat_completions", 0)],
    )
    .await
    .expect("seed route target");

    // A fresh live catalog omits the obsolete bundled default. It is still a
    // syntactically valid id, so the prune must consult the live catalog
    // rather than the id shape.
    let pruned = prune_stale_models(state.db(), "provider", &model_names(&["gemini-4.0-flash"]))
        .await
        .expect("prune stale models");
    assert_eq!(pruned, model_names(&["gemini-3.6-flash-tiered"]));

    let (models, manual) = stored_catalog(&state).await;
    assert_eq!(
        models,
        model_names(&["gemini-4.0-flash", "model-manual", "model-referenced"])
    );
    assert_eq!(manual, model_names(&["model-manual"]));
}

fn search_page(value: &serde_json::Value) -> (Vec<String>, Option<String>, bool) {
    let models = value["models"]
        .as_array()
        .expect("models array")
        .iter()
        .map(|model| model.as_str().expect("model name").to_owned())
        .collect::<Vec<_>>();
    let cursor = value["next_cursor"].as_str().map(str::to_owned);
    let has_more = value["has_more"].as_bool().expect("has_more flag");
    (models, cursor, has_more)
}

async fn search_models_page(state: &AppState, query: ProviderModelPageQuery) -> serde_json::Value {
    let Json(value) = search_provider_models(
        State(state.admin.clone()),
        Path("provider".to_owned()),
        Query(query),
    )
    .await
    .expect("search provider models");
    value
}

#[tokio::test]
async fn bounded_search_pages_through_the_whole_catalog_with_cursor() {
    let database = TestDatabase::open().await;
    let state = seed_test_provider(&database, crate::provider_adapters::GENERIC_ADAPTER_ID).await;

    let names: Vec<String> = (0..12).map(|index| format!("model-{index:02}")).collect();
    let refs: Vec<&str> = names.iter().map(String::as_str).collect();
    import_models(&state, &refs, false).await;

    let page1 = search_models_page(
        &state,
        ProviderModelPageQuery {
            q: None,
            limit: Some(5),
            cursor: None,
        },
    )
    .await;
    let (models1, cursor1, has_more1) = search_page(&page1);
    assert_eq!(
        models1,
        model_names(&["model-00", "model-01", "model-02", "model-03", "model-04"])
    );
    assert!(has_more1);
    let cursor1 = cursor1.expect("first page next cursor");

    let page2 = search_models_page(
        &state,
        ProviderModelPageQuery {
            q: None,
            limit: Some(5),
            cursor: Some(cursor1),
        },
    )
    .await;
    let (models2, cursor2, has_more2) = search_page(&page2);
    assert_eq!(
        models2,
        model_names(&["model-05", "model-06", "model-07", "model-08", "model-09"])
    );
    assert!(has_more2);
    let cursor2 = cursor2.expect("second page next cursor");

    let page3 = search_models_page(
        &state,
        ProviderModelPageQuery {
            q: None,
            limit: Some(5),
            cursor: Some(cursor2),
        },
    )
    .await;
    let (models3, cursor3, has_more3) = search_page(&page3);
    assert_eq!(models3, model_names(&["model-10", "model-11"]));
    assert!(!has_more3);
    assert_eq!(cursor3, None);
}

#[tokio::test]
async fn bounded_search_cursor_pages_filtered_matches() {
    let database = TestDatabase::open().await;
    let state = seed_test_provider(&database, crate::provider_adapters::GENERIC_ADAPTER_ID).await;

    import_models(
        &state,
        &[
            "alpha-one",
            "beta-one",
            "alpha-two",
            "beta-two",
            "alpha-three",
        ],
        false,
    )
    .await;

    let page1 = search_models_page(
        &state,
        ProviderModelPageQuery {
            q: Some("alpha".to_owned()),
            limit: Some(2),
            cursor: None,
        },
    )
    .await;
    let (models1, cursor1, has_more1) = search_page(&page1);
    assert_eq!(models1, model_names(&["alpha-one", "alpha-three"]));
    assert!(has_more1);
    let cursor1 = cursor1.expect("filtered first page cursor");

    let page2 = search_models_page(
        &state,
        ProviderModelPageQuery {
            q: Some("alpha".to_owned()),
            limit: Some(2),
            cursor: Some(cursor1),
        },
    )
    .await;
    let (models2, cursor2, has_more2) = search_page(&page2);
    assert_eq!(models2, model_names(&["alpha-two"]));
    assert!(!has_more2);
    assert_eq!(cursor2, None);
}

#[tokio::test]
async fn bounded_search_rejects_a_foreign_provider_cursor() {
    let database = TestDatabase::open().await;
    let state = seed_test_provider(&database, crate::provider_adapters::GENERIC_ADAPTER_ID).await;

    import_models(&state, &["model-a"], false).await;
    let foreign = super::models_list::encode_provider_model_cursor("other-provider:model-a");
    let error = search_provider_models(
        State(state.admin.clone()),
        Path("provider".to_owned()),
        Query(ProviderModelPageQuery {
            q: None,
            limit: Some(5),
            cursor: Some(foreign),
        }),
    )
    .await
    .expect_err("foreign cursor must be rejected");
    assert_eq!(error.0, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn provider_credentials_filter_preserves_order_and_omits_secrets() {
    use super::keys::{ProviderKeyPageQuery, list_provider_keys};
    use crate::infra::db::stores::{ProviderKeyStoreMut, ProviderReadStore};
    use crate::provider_adapters::keys::ProviderCredentialType;

    let database = TestDatabase::open().await;
    let state = seed_test_provider(&database, "cline").await;
    for id in ["account-first", "account-manual", "account-second"] {
        crate::support::test_support::seed_provider_key(
            &database.db,
            "provider",
            id,
            b"test credential",
            false,
        )
        .await
        .expect("seed credential");
    }

    database
        .db
        .write(|transaction| {
            for id in ["account-first", "account-second"] {
                let mut record = transaction.provider_api_key(id)?.expect("seeded account");
                record.insert("credential_type", Field::Text("oauth".to_owned()));
                transaction.put_provider_api_key(id, &record)?;
            }
            Ok(())
        })
        .await
        .expect("mark account rows");

    let list_page = |credential_type, cursor, limit| {
        list_provider_keys(
            State(state.admin.clone()),
            Path("provider".to_owned()),
            Query(ProviderKeyPageQuery {
                credential_type,
                cursor,
                limit: Some(limit),
            }),
        )
    };
    let Json(first) = list_page(Some(ProviderCredentialType::OAuth), None, 1)
        .await
        .expect("first account page");
    assert_eq!(first["keys"][0]["id"], "account-first");
    assert_eq!(first["keys"][0]["credential_type"], "oauth");
    assert!(first["keys"][0].get("secret").is_none());
    let cursor = first["next_cursor"].as_str().expect("next page").to_owned();
    let Json(second) = list_page(Some(ProviderCredentialType::OAuth), Some(cursor), 1)
        .await
        .expect("second account page");
    assert_eq!(second["keys"][0]["id"], "account-second");
    let Json(keys) = list_page(Some(ProviderCredentialType::ApiKey), None, 50)
        .await
        .expect("API key page");
    assert_eq!(keys["keys"].as_array().expect("keys").len(), 1);
    assert_eq!(keys["keys"][0]["id"], "account-manual");
    let Json(all) = list_page(None, None, 50).await.expect("unfiltered page");
    assert_eq!(all["keys"].as_array().expect("credentials").len(), 3);
}

#[tokio::test]
async fn quota_overview_reports_cached_headroom_and_next_reset_without_upstream_calls() {
    use crate::state::{AdminRuntime, GatewayGates};
    use axum::extract::FromRef;
    use serde_json::json;
    let database = TestDatabase::open().await;
    let state = seed_test_provider(&database, "openai_codex").await;
    let reset_at = crate::support::clock::unix_seconds() + 900;
    let now = crate::support::clock::now_instant();
    let snapshot = json!({
        "plan": null,
        "limit_reached": false,
        "reset_credits_available": null,
        "quotas": [{
            "id": "five_hour",
            "label": "5h",
            "used_percent": 75.0,
            "remaining_percent": 25.0,
            "reset_at": reset_at,
            "window_seconds": 18000,
            "uncapped": false
        }],
        "credit_balance": null
    });
    state
        .cache_provider_usage(
            "key-1".to_owned(),
            crate::state::ProviderUsageCacheEntry {
                provider_id: "provider".to_owned(),
                snapshot: Some(snapshot),
                fetched_at_ms: Some(crate::support::clock::unix_millis()),
                fetched_at: Some(now),
                last_attempt_at: now,
                last_error: None,
            },
            state.provider_usage_cache_epoch(),
        )
        .await;

    let Json(payload) = provider_quota_overview(
        State(<AdminRuntime as FromRef<AppState>>::from_ref(&state)),
        State(<GatewayGates as FromRef<AppState>>::from_ref(&state)),
        Query(super::quota_overview::ProviderQuotaQuery { cursor: None }),
    )
    .await
    .expect("quota overview");
    let provider = &payload["providers"][0];
    assert_eq!(provider["provider_id"], "provider");
    assert_eq!(provider["status"], "known");
    assert_eq!(provider["known_keys"], 1);
    assert_eq!(provider["best_headroom_percent"], 25.0);
    assert_eq!(provider["next_reset_at"], reset_at);
    assert!(payload["next_cursor"].is_null());
}

#[tokio::test]
async fn quota_overview_marks_adapters_without_usage_reporting_as_unsupported() {
    use crate::state::{AdminRuntime, GatewayGates};
    use axum::extract::FromRef;
    let database = TestDatabase::open().await;
    let state = seed_test_provider(&database, "generic").await;

    let Json(payload) = provider_quota_overview(
        State(<AdminRuntime as FromRef<AppState>>::from_ref(&state)),
        State(<GatewayGates as FromRef<AppState>>::from_ref(&state)),
        Query(super::quota_overview::ProviderQuotaQuery { cursor: None }),
    )
    .await
    .expect("quota overview");
    let provider = &payload["providers"][0];
    assert_eq!(provider["status"], "unsupported");
    assert_eq!(provider["known_keys"], 0);
    assert!(provider["best_headroom_percent"].is_null());
}

fn key_probe_input(
    adapter_id: &str,
    base_url: &str,
    api_key: &str,
) -> key_probe::ProviderKeyProbeInput {
    serde_json::from_value(json!({
        "adapter_id": adapter_id,
        "base_url": base_url,
        "auth_type": "bearer",
        "preferred_protocol": "chat_completions",
        "api_key": api_key,
    }))
    .expect("probe input")
}

#[tokio::test]
async fn key_probe_rejects_invalid_input_before_contacting_upstream() {
    let cases = [
        (
            crate::provider_adapters::GENERIC_ADAPTER_ID,
            "https://provider.example/v1",
            "   ",
            "API key must not be empty",
        ),
        (
            crate::provider_adapters::GENERIC_ADAPTER_ID,
            "https://provider.example/v1",
            &"k".repeat(4097),
            "API key is too long",
        ),
        (
            "no-such-adapter",
            "https://provider.example/v1",
            "key",
            "unknown provider adapter",
        ),
        (
            crate::provider_adapters::GENERIC_ADAPTER_ID,
            "ftp://provider.example/v1",
            "key",
            "Provider URL must use http or https",
        ),
        (
            crate::provider_adapters::GENERIC_ADAPTER_ID,
            "https://127.0.0.1:9/v1",
            "key",
            "local",
        ),
    ];
    for (adapter_id, base_url, api_key, expected) in cases {
        let database = TestDatabase::open().await;
        let state = AppState::new(database.config(), database.db.clone());
        let result = test_provider_key(
            State(state.admin.clone()),
            State(state.gates.clone()),
            Json(key_probe_input(adapter_id, base_url, api_key)),
        )
        .await;
        let (status, body) = result.expect_err("invalid probe input must be rejected");
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let message = body.0["error"]["message"].as_str().unwrap_or_default();
        assert!(
            message.contains(expected),
            "{message} should contain {expected}"
        );
        assert!(!message.contains("kkkk"), "error must not echo the API key");
    }
}

fn provider_update_input(base_url: &str, name: &str) -> ProviderInput {
    serde_json::from_value(json!({
        "id": "provider",
        "name": name,
        "base_url": base_url,
        "auth_type": "bearer",
        "preferred_protocol": "chat_completions",
        "supported_protocols": ["chat_completions"],
        "enabled": true,
        "api_keys": []
    }))
    .expect("provider request")
}

async fn seed_public_provider(database: &TestDatabase) -> AppState {
    seed_provider(
        &database.db,
        ProviderSeed {
            id: "provider",
            name: "Mock provider",
            base_url: "https://api.mistral.ai/v1",
            adapter_id: crate::provider_adapters::GENERIC_ADAPTER_ID,
            auth_type: "bearer",
            model_prefix: "mock",
            preferred_protocol: "chat_completions",
            supported_protocols: &["chat_completions"],
        },
    )
    .await
    .expect("seed provider");
    AppState::new(database.config(), database.db.clone())
}

async fn stored_base_url(state: &AppState) -> String {
    state
        .db()
        .read(|transaction| {
            let record = transaction
                .get::<Record>(Table::Providers, "provider")?
                .ok_or(crate::infra::storage::StorageError::NotFound)?;
            Ok(record.text("base_url")?.to_owned())
        })
        .await
        .expect("stored provider")
}

#[tokio::test]
async fn provider_origin_change_requires_a_single_use_step_up() {
    use crate::state::{AdminRequestContext, AdminStepUpScope};
    let database = TestDatabase::open().await;
    let state = seed_public_provider(&database).await;
    let context = Some(axum::Extension(AdminRequestContext {
        family_id: "family-a".to_owned(),
    }));
    let change = || provider_update_input("https://api.openai.com/v1", "Mock provider");

    // No proof: refused, and the stored origin is untouched.
    let refused = update_provider(
        State(state.admin.clone()),
        State(state.gates.clone()),
        Path("provider".into()),
        HeaderMap::new(),
        context.clone(),
        Json(change()),
    )
    .await;
    assert_eq!(
        refused.err().map(|(status, _)| status),
        Some(StatusCode::FORBIDDEN)
    );
    assert_eq!(stored_base_url(&state).await, "https://api.mistral.ai/v1");

    // A proof for another scope is refused as well.
    let wrong_scope = state
        .issue_admin_step_up_proof("family-a".to_owned(), AdminStepUpScope::DatabaseExport)
        .await
        .expect("proof");
    let mut headers = HeaderMap::new();
    headers.insert("x-exoroute-step-up", wrong_scope.parse().expect("header"));
    let refused = update_provider(
        State(state.admin.clone()),
        State(state.gates.clone()),
        Path("provider".into()),
        headers,
        context.clone(),
        Json(change()),
    )
    .await;
    assert_eq!(
        refused.err().map(|(status, _)| status),
        Some(StatusCode::FORBIDDEN)
    );
    assert_eq!(stored_base_url(&state).await, "https://api.mistral.ai/v1");

    // A matching proof is accepted once, and the origin is then updated.
    let proof = state
        .issue_admin_step_up_proof(
            "family-a".to_owned(),
            AdminStepUpScope::ProviderEndpointChange,
        )
        .await
        .expect("proof");
    let mut headers = HeaderMap::new();
    headers.insert("x-exoroute-step-up", proof.parse().expect("header"));
    let Json(_) = update_provider(
        State(state.admin.clone()),
        State(state.gates.clone()),
        Path("provider".into()),
        headers.clone(),
        context.clone(),
        Json(change()),
    )
    .await
    .expect("authorized origin change succeeds");
    assert_eq!(stored_base_url(&state).await, "https://api.openai.com/v1");

    // The same proof cannot be replayed for another change.
    let replay = update_provider(
        State(state.admin.clone()),
        State(state.gates.clone()),
        Path("provider".into()),
        headers,
        context.clone(),
        Json(provider_update_input(
            "https://api.mistral.ai/v1",
            "Mock provider",
        )),
    )
    .await;
    assert_eq!(
        replay.err().map(|(status, _)| status),
        Some(StatusCode::FORBIDDEN)
    );
}

#[tokio::test]
async fn provider_rename_without_route_change_needs_no_step_up() {
    let database = TestDatabase::open().await;
    let state = seed_public_provider(&database).await;
    let Json(_) = update_provider(
        State(state.admin.clone()),
        State(state.gates.clone()),
        Path("provider".into()),
        HeaderMap::new(),
        None,
        Json(provider_update_input(
            "https://api.mistral.ai/v1",
            "Renamed",
        )),
    )
    .await
    .expect("rename does not need step-up");
}
