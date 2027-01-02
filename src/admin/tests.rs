//! Admin barrel regression tests: preset catalog, provider validation,
//! model discovery parsing, failed-key behavior, and password policy.
//!
//! These tests exercise cross-module contracts, so they live at the barrel
//! level instead of inside a single feature module.

use super::{
    AppState, ProviderInput, list_provider_presets, normalized_provider_model_prefix,
    normalized_provider_model_prefix_for_adapter, provider_adapters, providers,
    reload_provider_presets, validate_provider,
};
use super::{Argon2, Json, PasswordHasher, SaltString};
use super::{MAX_ADMIN_PASSWORD_HASH_BYTES, is_supported_admin_password_hash};
use super::{hash_admin_password, json};
use crate::admin::providers::{parse_provider_model_page, provider_models_url};
use crate::security::password_policy::password_needs_change;
use crate::{
    infra::storage::{Record, Table},
    provider_adapters::codex::auth as codex,
    support::test_support::TestDatabase,
};
use axum::extract::{Json as AxumJson, State as AxumState};

#[tokio::test]
async fn provider_preset_catalog_exposes_categories_labels_and_adapter_ids() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let Json(value) = list_provider_presets(AxumState(state.admin.clone()))
        .await
        .expect("provider preset catalog");
    let presets = value["presets"]
        .as_array()
        .expect("preset list in response");
    let custom = presets
        .iter()
        .find(|preset| preset["id"] == "custom")
        .expect("custom preset");
    let codex = presets
        .iter()
        .find(|preset| preset["id"] == "openai_codex")
        .expect("Codex preset");
    let kilo = presets
        .iter()
        .find(|preset| preset["id"] == "kilo_gateway")
        .expect("Kilo Gateway preset");
    let command = presets
        .iter()
        .find(|preset| preset["id"] == "command_code")
        .expect("Command Code preset");
    assert_eq!(custom["adapter_id"], provider_adapters::GENERIC_ADAPTER_ID);
    assert_eq!(custom["category"], "custom");
    assert_eq!(custom["labels"].as_array().map(Vec::len), Some(0));
    assert_eq!(custom["protocol_selectable"], true);
    assert_eq!(
        custom["default_supported_protocols"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    assert_eq!(codex["adapter_id"], provider_adapters::CODEX_ADAPTER_ID);
    assert_eq!(codex["category"], "oauth");
    assert_eq!(codex["protocol_selectable"], false);
    assert_eq!(codex["capabilities"]["oauth_accounts"], true);
    assert_eq!(
        kilo["adapter_id"],
        provider_adapters::KILO_GATEWAY_ADAPTER_ID
    );
    assert_eq!(kilo["category"], "gateway");
    assert_eq!(kilo["default_base_url"], "https://api.kilo.ai/api/gateway");
    assert_eq!(kilo["default_preferred_protocol"], "chat_completions");
    assert_eq!(kilo["capabilities"]["model_discovery"], true);
    assert_eq!(command["category"], "gateway");
}

#[test]
fn codex_provider_requires_its_fixed_responses_endpoint_without_api_keys() {
    let mut input = ProviderInput {
        id: String::new(),
        name: "OpenAI Codex".to_owned(),
        base_url: codex::BASE_URL.to_owned(),
        logo_url: None,
        model_prefix: None,
        adapter_id: Some(provider_adapters::CODEX_ADAPTER_ID.to_owned()),
        enabled: true,
        auth_type: "codex_oauth".to_owned(),
        auth_header: None,
        custom_headers: None,
        api_key: None,
        api_keys: Vec::new(),
        local_rpm_target: None,
        proxy_id: super::providers::provider_view::ProxyBindingUpdate::Unchanged,
        preferred_protocol: "responses".to_owned(),
        supported_protocols: vec!["responses".to_owned()],
        thinking_mode: None,
        thinking_override: None,
        key_strategy: None,
    };
    assert!(validate_provider(&input, provider_adapters::CODEX_ADAPTER_ID, false).is_ok());
    assert!(validate_provider(&input, "unregistered", false).is_err());
    input.base_url = "https://attacker.example/backend-api/codex".to_owned();
    assert!(validate_provider(&input, provider_adapters::CODEX_ADAPTER_ID, false).is_err());
    input.base_url = codex::BASE_URL.to_owned();
    input.logo_url = Some("https://cdn.example.com/provider.png".to_owned());
    assert!(validate_provider(&input, provider_adapters::CODEX_ADAPTER_ID, false).is_ok());
    input.logo_url = Some("http://cdn.example.com/provider.png".to_owned());
    assert!(validate_provider(&input, provider_adapters::CODEX_ADAPTER_ID, false).is_err());
    input.logo_url = Some("https://127.0.0.1/provider.png".to_owned());
    assert!(validate_provider(&input, provider_adapters::CODEX_ADAPTER_ID, false).is_err());
    input.logo_url = Some(format!("https://cdn.example.com/{}", "x".repeat(2048)));
    assert!(validate_provider(&input, provider_adapters::CODEX_ADAPTER_ID, false).is_err());
    input.logo_url = None;
    input.api_keys.push("not-an-oauth-token".to_owned());
    assert!(validate_provider(&input, provider_adapters::CODEX_ADAPTER_ID, false).is_err());
}

#[test]
fn devin_cli_provider_accepts_the_local_process_endpoint() {
    let mut input = ProviderInput {
        id: String::new(),
        name: "Devin CLI".to_owned(),
        base_url: "devin://acp/stdio".to_owned(),
        logo_url: None,
        model_prefix: Some("devin".to_owned()),
        adapter_id: Some(provider_adapters::DEVIN_CLI_ADAPTER_ID.to_owned()),
        enabled: true,
        auth_type: "none".to_owned(),
        auth_header: None,
        custom_headers: None,
        api_key: None,
        api_keys: Vec::new(),
        local_rpm_target: None,
        proxy_id: super::providers::provider_view::ProxyBindingUpdate::Unchanged,
        preferred_protocol: "chat_completions".to_owned(),
        supported_protocols: vec!["chat_completions".to_owned()],
        thinking_mode: None,
        thinking_override: None,
        key_strategy: None,
    };
    assert!(validate_provider(&input, provider_adapters::DEVIN_CLI_ADAPTER_ID, false).is_ok());
    input.base_url = "https://attacker.example/acp".to_owned();
    assert!(validate_provider(&input, provider_adapters::DEVIN_CLI_ADAPTER_ID, false).is_err());
    input.base_url = "devin://acp/stdio".to_owned();
    input.api_keys.push("not-a-credential".to_owned());
    assert!(validate_provider(&input, provider_adapters::DEVIN_CLI_ADAPTER_ID, false).is_err());
}

#[test]
fn header_auth_defaults_the_api_key_header_name() {
    use super::providers::validation::normalized_provider_auth_header;
    assert_eq!(
        normalized_provider_auth_header(None, "header").as_deref(),
        Some("x-api-key")
    );
    assert_eq!(
        normalized_provider_auth_header(Some("  "), "header").as_deref(),
        Some("x-api-key")
    );
    assert_eq!(
        normalized_provider_auth_header(Some(" api-key "), "header").as_deref(),
        Some("api-key")
    );
    assert_eq!(normalized_provider_auth_header(None, "bearer"), None);

    let mut input = ProviderInput {
        id: String::new(),
        name: "Anthropic".to_owned(),
        base_url: "https://api.anthropic.com/v1".to_owned(),
        logo_url: None,
        model_prefix: Some("anthropic".to_owned()),
        adapter_id: Some(provider_adapters::ANTHROPIC_ADAPTER_ID.to_owned()),
        enabled: true,
        auth_type: "header".to_owned(),
        auth_header: None,
        custom_headers: None,
        api_key: None,
        api_keys: vec!["sk-ant-test".to_owned()],
        local_rpm_target: None,
        proxy_id: super::providers::provider_view::ProxyBindingUpdate::Unchanged,
        preferred_protocol: "messages".to_owned(),
        supported_protocols: vec!["messages".to_owned()],
        thinking_mode: None,
        thinking_override: None,
        key_strategy: None,
    };
    assert!(validate_provider(&input, provider_adapters::ANTHROPIC_ADAPTER_ID, false).is_ok());
    input.auth_header = Some("x-custom-auth".to_owned());
    assert!(validate_provider(&input, provider_adapters::ANTHROPIC_ADAPTER_ID, false).is_ok());
    input.auth_header = Some("bad header!".to_owned());
    assert!(validate_provider(&input, provider_adapters::ANTHROPIC_ADAPTER_ID, false).is_err());
}

#[test]
fn provider_model_prefixes_are_normalized_and_bounded() {
    assert_eq!(
        normalized_provider_model_prefix(None, "OpenAI Compatible").unwrap(),
        "openai-compatible"
    );
    assert_eq!(
        normalized_provider_model_prefix(Some(" My.OpenAI_vendor-1 "), "provider").unwrap(),
        "my.openai_vendor-1"
    );
    assert!(normalized_provider_model_prefix(Some("/openai"), "provider").is_err());
    assert!(normalized_provider_model_prefix(Some("openai/compat"), "provider").is_err());
    assert!(normalized_provider_model_prefix(Some(&"a".repeat(65)), "provider").is_err());
    assert_eq!(
        normalized_provider_model_prefix_for_adapter(
            None,
            "command-code",
            provider_adapters::COMMAND_CODE_ADAPTER_ID,
        )
        .unwrap(),
        "cmc"
    );
    assert_eq!(
        normalized_provider_model_prefix_for_adapter(
            None,
            "openai-codex",
            provider_adapters::CODEX_ADAPTER_ID,
        )
        .unwrap(),
        "cx"
    );
    assert_eq!(
        normalized_provider_model_prefix_for_adapter(
            None,
            "kilo-ai-gateway",
            provider_adapters::KILO_GATEWAY_ADAPTER_ID,
        )
        .unwrap(),
        "kilo"
    );
}

#[test]
fn models_url_preserves_existing_v1_or_models_path() {
    assert_eq!(
        provider_models_url("https://api.example.com/v1/")
            .unwrap()
            .as_str(),
        "https://api.example.com/v1/models"
    );
    assert_eq!(
        provider_models_url("https://api.example.com/models")
            .unwrap()
            .as_str(),
        "https://api.example.com/models"
    );
    assert_eq!(
        provider_models_url("https://api.example.com")
            .unwrap()
            .as_str(),
        "https://api.example.com/v1/models"
    );
}

#[test]
fn parses_openai_and_google_style_model_identifiers() {
    let openai = parse_provider_model_page(&json!({
        "object":"list",
        "data":[{"id":"gpt-4.1"},{"id":"gpt-4.1-mini"},{"owned_by":"openai"}]
    }))
    .unwrap();
    assert_eq!(openai.models, ["gpt-4.1", "gpt-4.1-mini"]);
    assert!(!openai.has_more);

    let google = parse_provider_model_page(&json!({
        "models":[{"name":"models/gemini-2.5-pro"}]
    }))
    .unwrap();
    assert_eq!(google.models, ["models/gemini-2.5-pro"]);
}

#[test]
fn model_page_reads_anthropic_pagination_cursor_and_rejects_unknown_shapes() {
    let page = parse_provider_model_page(&json!({
        "data":[{"id":"claude-3-7-sonnet-latest"}],
        "has_more":true,
        "last_id":"claude-3-7-sonnet-latest"
    }))
    .unwrap();
    assert!(page.has_more);
    assert_eq!(
        page.next_cursor.as_deref(),
        Some("claude-3-7-sonnet-latest")
    );
    assert!(parse_provider_model_page(&json!({"items":[]})).is_err());
}

#[tokio::test]
async fn failed_provider_key_is_saved_with_warning_and_never_returned() {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.master_key = Some([17_u8; 32]);
    config.allow_private_provider_urls = true;
    let state = AppState::new(config, database.db.clone());
    let input: ProviderInput = serde_json::from_value(json!({
        "name":"Test provider",
        "base_url":"http://127.0.0.1:1/v1",
        "auth_type":"bearer",
        "api_keys":["invalid-but-saved"],
        "preferred_protocol":"chat_completions",
        "supported_protocols":["chat_completions"]
    }))
    .expect("provider request");
    let AxumJson(response) = providers::create_provider(
        AxumState(state.admin.clone()),
        AxumState(state.gates.clone()),
        AxumJson(input),
    )
    .await
    .expect("provider with failed credential is still saved");

    assert_eq!(response["key_tests"][0]["test_passed"], false);
    assert!(response["key_tests"][0]["warning"].as_str().is_some());
    assert!(!response.to_string().contains("invalid-but-saved"));
    let provider_id = response["id"]
        .as_str()
        .expect("created provider id")
        .to_owned();
    let rows = state
        .db()
        .read(move |transaction| {
            let provider = transaction
                .get::<Record>(Table::Providers, &provider_id)?
                .ok_or(crate::infra::storage::StorageError::NotFound)?;
            let prefix = crate::infra::db::provider_api_key_index_prefix(&provider_id, false)?;
            let key_ids =
                transaction.scan_prefix::<String>(Table::ProviderApiKeyIndex, &prefix, 10)?;
            let (_, key_id) = key_ids
                .first()
                .ok_or(crate::infra::storage::StorageError::NotFound)?;
            let key = transaction
                .get::<Record>(Table::ProviderApiKeys, key_id)?
                .ok_or(crate::infra::storage::StorageError::NotFound)?;
            Ok((provider, key))
        })
        .await
        .expect("persisted provider and key");
    assert_eq!(rows.0.integer("api_key_count").expect("key count"), 1);
    assert!(
        !rows
            .1
            .boolean("last_test_passed")
            .expect("failed test state")
    );
    let encrypted = rows.1.bytes("secret").expect("encrypted provider key");
    assert!(
        !encrypted
            .windows(b"invalid-but-saved".len())
            .any(|window| window == b"invalid-but-saved")
    );
    assert_eq!(
        crate::security::decrypt_secret(
            state.config().master_key.as_ref(),
            &crate::security::SecretContext::provider_key(rows.1.text("id").expect("key id")),
            Some(encrypted),
        )
        .expect("decrypt stored key")
        .as_deref(),
        Some("invalid-but-saved")
    );
}

#[test]
fn weak_default_passwords_are_always_forced_to_change() {
    for password in ["123456", "admin123456", "aaaaaaaaaaaa", "password123456"] {
        assert!(password_needs_change(password), "{password}");
    }
    assert!(!password_needs_change("generated-random-credential-2026"));
}

#[test]
fn imported_admin_hashes_must_use_bounded_argon2id_parameters() {
    let current = hash_admin_password("strong test password").expect("hash password");
    assert!(is_supported_admin_password_hash(&current));
    assert!(!is_supported_admin_password_hash(
        &"x".repeat(MAX_ADMIN_PASSWORD_HASH_BYTES + 1)
    ));

    let weak_params = argon2::Params::new(8_192, 1, 1, None).expect("weak test parameters");
    let weak_hasher = Argon2::new(
        argon2::Algorithm::Argon2id,
        argon2::Version::V0x13,
        weak_params,
    );
    let salt = SaltString::generate(&mut rand::rngs::OsRng);
    let weak = weak_hasher
        .hash_password(b"weak test password", &salt)
        .expect("hash with weak parameters")
        .to_string();
    assert!(!is_supported_admin_password_hash(&weak));
}

#[tokio::test]
async fn provider_catalog_template_and_invalid_yaml_fall_back_to_builtin() {
    let database = TestDatabase::open().await;
    let path = database.config().app_dir.join("providers.yaml");
    assert!(
        crate::config::provider_catalog::ensure_providers_yaml_template(&path)
            .expect("create template")
    );
    let template = crate::config::provider_catalog::load_providers_yaml(&path)
        .expect("template is valid YAML");
    assert!(template.providers.is_empty());

    std::fs::write(&path, "providers:\n  bad: [not-a-map]\n").expect("write invalid YAML");
    let state = AppState::new(database.config(), database.db.clone());
    assert_eq!(
        state.provider_presets_snapshot().all().len(),
        provider_adapters::ProviderPresetCatalog::built_in()
            .all()
            .len()
    );
    assert!(
        state
            .provider_presets_snapshot()
            .find("opencode_go")
            .is_some()
    );
}

#[tokio::test]
async fn get_presets_and_reload_endpoint_reflect_catalog_overlay() {
    let database = TestDatabase::open().await;
    let path = database.config().app_dir.join("providers.yaml");
    std::fs::write(
        &path,
        "providers:\n  opencode_go:\n    default_models: [user-go-model]\n  opencode_zen:\n    default_models: [user-zen-model]\n",
    )
    .expect("write catalog");
    let state = AppState::new(database.config(), database.db.clone());

    let Json(value) = list_provider_presets(AxumState(state.admin.clone()))
        .await
        .expect("preset list");
    let presets = value["presets"].as_array().expect("presets array");
    assert!(presets.iter().any(|preset| preset["id"] == "opencode_go"));
    assert!(
        state
            .provider_presets_default_models("opencode_go", "opencode_go")
            .contains(&"user-go-model".to_owned())
    );
    assert!(
        state
            .provider_presets_default_models("opencode_zen", "opencode_zen")
            .contains(&"user-zen-model".to_owned())
    );

    std::fs::write(
        &path,
        "providers:\n  opencode_go:\n    default_models: [reloaded-go-model]\n",
    )
    .expect("rewrite catalog");
    let Json(reloaded) = reload_provider_presets(AxumState(state.admin.clone()))
        .await
        .expect("reload succeeds");
    assert_eq!(reloaded["reloaded"], true);
    assert_eq!(
        reloaded["provider_count"],
        state.provider_presets_snapshot().all().len()
    );
    assert_eq!(reloaded["overlaid_providers"][0], "opencode_go");
    assert!(
        state
            .provider_presets_default_models("opencode_go", "opencode_go")
            .contains(&"reloaded-go-model".to_owned())
    );

    std::fs::write(&path, "providers:\n  opencode_go:\n    default_models: [too, many, x]\n    model_overrides:\n      x:\n        pricing: { input_per_million: -1.0 }\n").expect("write invalid edit");
    let (bad_status, _) = reload_provider_presets(AxumState(state.admin.clone()))
        .await
        .expect_err("invalid YAML is rejected");
    assert_eq!(bad_status, axum::http::StatusCode::BAD_REQUEST);
    assert!(
        state
            .provider_presets_default_models("opencode_go", "opencode_go")
            .contains(&"reloaded-go-model".to_owned())
    );
}

async fn seeded_admin_state(
    password: &str,
) -> (
    crate::support::test_support::TestDatabase,
    crate::state::AppState,
) {
    let database = crate::support::test_support::TestDatabase::open().await;
    let hash = hash_admin_password(password).expect("hash admin password");
    database
        .db
        .write(move |transaction| {
            transaction.put(
                crate::infra::storage::Table::AdminAuth,
                "singleton",
                &crate::infra::storage::Record::new()
                    .with(
                        "password_hash",
                        crate::infra::storage::Field::Text(hash.clone()),
                    )
                    .with(
                        "must_change_password",
                        crate::infra::storage::Field::Bool(false),
                    ),
            )
        })
        .await
        .expect("seed admin credential");
    let state = crate::state::AppState::new(database.config(), database.db.clone());
    (database, state)
}

fn password_change_request(token: &str, current: &str) -> axum::http::Request<axum::body::Body> {
    axum::http::Request::builder()
        .method("PUT")
        .uri("/api/v1/admin/settings/admin-password")
        .header("authorization", format!("Bearer {token}"))
        .header("content-type", "application/json")
        .body(axum::body::Body::from(
            json!({"current_password": current, "new_password": "another-strong-passphrase-2026"})
                .to_string(),
        ))
        .expect("password change request")
}

#[tokio::test]
async fn password_change_guesses_share_the_admin_login_limit() {
    use tower::ServiceExt;
    let (_database, state) = seeded_admin_state("the-current-admin-passphrase").await;
    let token = super::sessions::issue_admin_session(&state.admin, false)
        .await
        .expect("session")
        .access_token;
    let app = crate::app::router(state.clone());
    let mut statuses = Vec::new();
    let mut retry_after = None;
    for _ in 0..40 {
        let response = app
            .clone()
            .oneshot(password_change_request(&token, "guess-of-the-password"))
            .await
            .expect("response");
        statuses.push(response.status());
        if response.status() == axum::http::StatusCode::TOO_MANY_REQUESTS {
            retry_after = response.headers().get("retry-after").cloned();
            break;
        }
    }
    let unauthorized = statuses
        .iter()
        .filter(|status| **status == axum::http::StatusCode::UNAUTHORIZED)
        .count();
    assert_eq!(
        statuses.last(),
        Some(&axum::http::StatusCode::TOO_MANY_REQUESTS)
    );
    assert_eq!(
        unauthorized, 5,
        "the login bucket allows 5 attempts before 429: {statuses:?}"
    );
    assert!(retry_after.is_some(), "429 carries Retry-After");
}

#[tokio::test]
async fn password_change_refuses_oversized_current_password_and_accepts_a_valid_change() {
    use tower::ServiceExt;
    let (_database, state) = seeded_admin_state("the-current-admin-passphrase").await;
    let token = super::sessions::issue_admin_session(&state.admin, false)
        .await
        .expect("session")
        .access_token;
    let app = crate::app::router(state.clone());

    let oversized = "x".repeat(129);
    let refused = app
        .clone()
        .oneshot(password_change_request(&token, &oversized))
        .await
        .expect("oversized response");
    assert_eq!(refused.status(), axum::http::StatusCode::BAD_REQUEST);

    let accepted = app
        .oneshot(password_change_request(
            &token,
            "the-current-admin-passphrase",
        ))
        .await
        .expect("valid change response");
    assert_eq!(accepted.status(), axum::http::StatusCode::OK);
}

#[tokio::test]
async fn concurrent_wrong_guesses_do_not_block_correct_logins() {
    use axum::body::Body;
    let password = "the-current-admin-passphrase";
    let (_database, state) = seeded_admin_state(password).await;
    let login = |attempt: &'static str| {
        let admin = state.admin.clone();
        tokio::spawn(async move {
            let request = axum::http::Request::builder()
                .method("POST")
                .uri("/api/v1/admin/auth/login")
                .header("content-type", "application/json")
                .body(Body::from(json!({"password": attempt}).to_string()))
                .expect("login request");
            super::auth::admin_login(axum::extract::State(admin), request)
                .await
                .map(|response| response.status())
                .unwrap_or_else(|(status, _)| status)
        })
    };
    let mut wrong = Vec::new();
    let mut right = Vec::new();
    for _ in 0..6 {
        wrong.push(login("wrong-guess-passphrase"));
    }
    for _ in 0..20 {
        right.push(login(password));
    }
    let mut wrong_statuses = Vec::new();
    for task in wrong {
        wrong_statuses.push(task.await.expect("wrong task"));
    }
    let mut right_statuses = Vec::new();
    for task in right {
        right_statuses.push(task.await.expect("right task"));
    }
    assert!(
        wrong_statuses
            .iter()
            .all(|status| *status == axum::http::StatusCode::UNAUTHORIZED),
        "{wrong_statuses:?}"
    );
    assert_eq!(
        right_statuses
            .iter()
            .filter(|status| **status == axum::http::StatusCode::OK)
            .count(),
        20,
        "every correct login succeeds: {right_statuses:?}"
    );
}

fn admin_login_http(
    content_type: &str,
    origin: Option<&str>,
    body: String,
) -> axum::http::Request<axum::body::Body> {
    let mut builder = axum::http::Request::builder()
        .method("POST")
        .uri("/api/v1/admin/auth/login")
        .header("host", "localhost:8686")
        .header("content-type", content_type);
    if let Some(origin) = origin {
        builder = builder.header("origin", origin);
    }
    builder
        .body(axum::body::Body::from(body))
        .expect("login request")
}

#[tokio::test]
async fn cross_site_admin_logins_are_refused_without_spending_the_login_limit() {
    use tower::ServiceExt;
    let password = "the-current-admin-passphrase";
    let (_database, state) = seeded_admin_state(password).await;
    let app = crate::app::router(state.clone());
    let body = json!({"password": password}).to_string();

    for _ in 0..5 {
        let text_plain = app
            .clone()
            .oneshot(admin_login_http(
                "text/plain",
                Some("http://localhost:8686"),
                body.clone(),
            ))
            .await
            .expect("text/plain response");
        assert_eq!(
            text_plain.status(),
            axum::http::StatusCode::UNSUPPORTED_MEDIA_TYPE
        );
        assert!(text_plain.headers().get("set-cookie").is_none());

        let foreign = app
            .clone()
            .oneshot(admin_login_http(
                "application/json",
                Some("https://evil.example"),
                body.clone(),
            ))
            .await
            .expect("foreign origin response");
        assert_eq!(foreign.status(), axum::http::StatusCode::FORBIDDEN);
        assert!(foreign.headers().get("set-cookie").is_none());
    }

    // Five refused requests did not use up the limit: the correct login
    // still succeeds, and a non-browser client with no Origin is accepted.
    let browser = app
        .clone()
        .oneshot(admin_login_http(
            "application/json",
            Some("http://localhost:8686"),
            body.clone(),
        ))
        .await
        .expect("same-origin response");
    assert_eq!(browser.status(), axum::http::StatusCode::OK);
    assert!(browser.headers().get("set-cookie").is_some());

    let client = app
        .oneshot(admin_login_http("application/json", None, body))
        .await
        .expect("client response");
    assert_eq!(client.status(), axum::http::StatusCode::OK);
}

#[tokio::test]
async fn key_portal_login_refuses_cross_site_posts_and_unknown_fields() {
    use tower::ServiceExt;
    let (_database, state) = seeded_admin_state("the-current-admin-passphrase").await;
    let app = crate::app::router(state.clone());
    let portal = |content_type: &str, origin: Option<&str>, body: &str| {
        let mut builder = axum::http::Request::builder()
            .method("POST")
            .uri("/api/v1/key-portal/login")
            .header("host", "localhost:8686")
            .header("content-type", content_type);
        if let Some(origin) = origin {
            builder = builder.header("origin", origin);
        }
        builder
            .body(axum::body::Body::from(body.to_owned()))
            .expect("portal request")
    };
    let key_body = json!({"api_key": "exo_not-a-real-key"}).to_string();

    let text_plain = app
        .clone()
        .oneshot(portal(
            "text/plain",
            Some("http://localhost:8686"),
            &key_body,
        ))
        .await
        .expect("text/plain response");
    assert_eq!(
        text_plain.status(),
        axum::http::StatusCode::UNSUPPORTED_MEDIA_TYPE
    );
    assert!(text_plain.headers().get("set-cookie").is_none());

    let foreign = app
        .clone()
        .oneshot(portal(
            "application/json",
            Some("https://evil.example"),
            &key_body,
        ))
        .await
        .expect("foreign origin response");
    assert_eq!(foreign.status(), axum::http::StatusCode::FORBIDDEN);
    assert!(foreign.headers().get("set-cookie").is_none());

    let extra_field = json!({"api_key": "exo_not-a-real-key", "role": "admin"}).to_string();
    let unknown = app
        .oneshot(portal(
            "application/json",
            Some("http://localhost:8686"),
            &extra_field,
        ))
        .await
        .expect("unknown field response");
    assert_eq!(unknown.status(), axum::http::StatusCode::BAD_REQUEST);
}

fn admin_login_over_proxy(
    origin: &str,
    forwarded_proto: Option<&str>,
    trusted: bool,
) -> axum::http::Request<axum::body::Body> {
    let host = origin
        .split_once("://")
        .map_or(origin, |(_, authority)| authority);
    let mut builder = axum::http::Request::builder()
        .method("POST")
        .uri("/api/v1/admin/auth/login")
        .header("host", host)
        .header("origin", origin)
        .header("content-type", "application/json");
    if let Some(proto) = forwarded_proto {
        builder = builder.header("x-forwarded-proto", proto);
    }
    let mut request = builder
        .body(axum::body::Body::from(
            json!({"password": "the-current-admin-passphrase"}).to_string(),
        ))
        .expect("proxied login request");
    let peer = if trusted {
        std::net::SocketAddr::from(([127, 0, 0, 1], 40_000))
    } else {
        std::net::SocketAddr::from(([203, 0, 113, 7], 40_000))
    };
    request
        .extensions_mut()
        .insert(axum::extract::ConnectInfo(peer));
    request
}

/// Status, Set-Cookie (if any) and body text of a login response.
async fn login_outcome(
    response: axum::response::Response,
) -> (axum::http::StatusCode, Option<String>, String) {
    let status = response.status();
    let cookie = response
        .headers()
        .get("set-cookie")
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let body = axum::body::to_bytes(response.into_body(), 64 * 1024)
        .await
        .expect("login body");
    (status, cookie, String::from_utf8_lossy(&body).into_owned())
}

#[tokio::test]
async fn https_origin_over_plain_http_gets_no_cookie_and_correct_proxy_gets_secure() {
    use tower::ServiceExt;
    let (database, _) = seeded_admin_state("the-current-admin-passphrase").await;
    // The public name is served through a proxy, so it must be in the allowlist.
    let mut config = database.config();
    config.allowed_hosts = vec!["admin.example.test".to_owned()];
    let state = crate::state::AppState::new(config, database.db.clone());

    let (status, cookie, body) = login_outcome(
        crate::app::router(state.clone())
            .oneshot(admin_login_over_proxy(
                "https://admin.example.test",
                None,
                false,
            ))
            .await
            .expect("misconfigured proxy response"),
    )
    .await;
    assert_eq!(status, axum::http::StatusCode::FORBIDDEN, "{body}");
    assert!(cookie.is_none());
    assert!(body.contains("X-Forwarded-Proto"), "{body}");

    let mut config = database.config();
    config.trust_proxy_headers = true;
    config.allowed_hosts = vec!["admin.example.test".to_owned()];
    let trusted = crate::state::AppState::new(config, database.db.clone());
    let (status, cookie, body) = login_outcome(
        crate::app::router(trusted.clone())
            .oneshot(admin_login_over_proxy(
                "https://admin.example.test",
                Some("https"),
                true,
            ))
            .await
            .expect("correct proxy response"),
    )
    .await;
    assert_eq!(status, axum::http::StatusCode::OK, "{body}");
    let cookie = cookie.expect("refresh cookie");
    assert!(cookie.contains("Secure"), "{cookie}");

    let (status, cookie, body) = login_outcome(
        crate::app::router(state)
            .oneshot(admin_login_over_proxy("http://localhost:8686", None, false))
            .await
            .expect("loopback response"),
    )
    .await;
    assert_eq!(status, axum::http::StatusCode::OK, "{body}");
    let cookie = cookie.expect("loopback cookie");
    assert!(!cookie.contains("Secure"), "{cookie}");
}

/// Writer that appends every log line to a shared buffer.
#[derive(Clone, Default)]
struct LogCapture(std::sync::Arc<std::sync::Mutex<Vec<u8>>>);

impl std::io::Write for LogCapture {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// One process-wide capture for every test that reads log output. A scoped
/// subscriber would change callsite interest while other tests run in parallel
/// and drop events; a single global subscriber keeps interest stable.
fn global_log_capture() -> &'static LogCapture {
    static CAPTURE: std::sync::OnceLock<LogCapture> = std::sync::OnceLock::new();
    CAPTURE.get_or_init(|| {
        let capture = LogCapture::default();
        let subscriber = tracing_subscriber::fmt()
            .with_writer({
                let capture = capture.clone();
                move || capture.clone()
            })
            .with_ansi(false)
            .finish();
        tracing::subscriber::set_global_default(subscriber)
            .expect("no other test installs a global subscriber");
        capture
    })
}

#[tokio::test]
async fn refused_admin_logins_are_counted_and_logged_without_secrets() {
    use tower::ServiceExt;
    let capture = global_log_capture();

    let (_database, state) = seeded_admin_state("the-current-admin-passphrase").await;
    let guess = "a-wrong-admin-passphrase-2026";
    for _ in 0..4 {
        let mut request = admin_login_http(
            "application/json",
            Some("http://localhost:8686"),
            json!({"password": guess}).to_string(),
        );
        request
            .extensions_mut()
            .insert(axum::extract::ConnectInfo(std::net::SocketAddr::from((
                [203, 0, 113, 7],
                40_000,
            ))));
        let refused = crate::app::router(state.clone())
            .oneshot(request)
            .await
            .expect("refused login response");
        assert_eq!(refused.status(), axum::http::StatusCode::UNAUTHORIZED);
    }

    let logs = String::from_utf8(
        capture
            .0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone(),
    )
    .expect("utf-8 logs");
    assert!(logs.contains("admin credential request refused"), "{logs}");
    assert!(logs.contains("flow=\"login\""), "{logs}");
    assert!(logs.contains("reason=\"invalid_credentials\""), "{logs}");
    assert!(logs.contains("client=203.0.113.7"), "{logs}");
    assert!(!logs.contains(guess), "log must not carry the guess");
    assert!(
        !logs.contains("the-current-admin-passphrase"),
        "log must not carry the stored password"
    );
    // The first refusal from this client is logged; the rest inside the
    // interval are only counted. Other tests share the capture, so lines are
    // matched on this test's client address.
    let this_client_lines = logs
        .lines()
        .filter(|line| {
            line.contains("admin credential request refused") && line.contains("client=203.0.113.7")
        })
        .count();
    assert_eq!(this_client_lines, 1, "{logs}");
    let rendered = state.admin.auth_refusals.render();
    assert!(
        rendered.contains(
            "exoroute_admin_auth_refusals_total{flow=\"login\",reason=\"invalid_credentials\"} 4"
        ),
        "{rendered}"
    );
}

#[tokio::test]
async fn global_failure_slowdown_delays_but_never_refuses_a_valid_admin() {
    use tower::ServiceExt;
    let (_database, state) = seeded_admin_state("the-current-admin-passphrase").await;
    let counters = state.admin.auth_refusals.clone();
    for _ in 0..crate::state::GLOBAL_FAILURE_SLOWDOWN_THRESHOLD {
        counters.note_global_failure(1_000);
    }
    assert!(counters.slowdown_active(1_001));
    assert!(!counters.slowdown_active(1_000 + 61), "the window resets");

    // While slowed down, the correct password still logs in.
    let started = std::time::Instant::now();
    let response = crate::app::router(state.clone())
        .oneshot(admin_login_over_proxy("http://localhost:8686", None, false))
        .await
        .expect("login response");
    assert_eq!(response.status(), axum::http::StatusCode::OK);
    assert!(started.elapsed() < std::time::Duration::from_secs(30));
}
