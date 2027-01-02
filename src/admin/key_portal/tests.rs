use super::*;
use crate::{
    admin::{api_keys::rotate_api_key, router as admin_router},
    app::router::router as app_router,
    state::RequestLogRecord,
    support::test_support::{TestDatabase, seed_api_key},
};
use axum::{
    body::to_bytes,
    extract::{Path, State},
    http::{Request as HttpRequest, header},
};
use serde_json::Value;
use tower::ServiceExt;

const TOKEN_A: &str = "exo_11111111-1111-4111-8111-111111111111";
const TOKEN_B: &str = "exo_22222222-2222-4222-8222-222222222222";

async fn fixture() -> (TestDatabase, AppState) {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    seed_api_key(&database.db, "key-a", "Key A", TOKEN_A)
        .await
        .expect("seed key a");
    seed_api_key(&database.db, "key-b", "Key B", TOKEN_B)
        .await
        .expect("seed key b");
    (database, state)
}

async fn call(app: axum::Router, request: HttpRequest<Body>) -> axum::response::Response {
    app.oneshot(request).await.expect("router handles request")
}

async fn login(app: &axum::Router, token: &str) -> axum::response::Response {
    call(
        app.clone(),
        HttpRequest::builder()
            .method("POST")
            .uri("/api/v1/key-portal/login")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(json!({"api_key": token}).to_string()))
            .expect("login request"),
    )
    .await
}

fn session_cookie(response: &axum::response::Response) -> String {
    let header = response
        .headers()
        .get(header::SET_COOKIE)
        .expect("session cookie")
        .to_str()
        .expect("cookie text");
    assert!(header.starts_with("exoroute_key_session="));
    assert!(header.contains("HttpOnly"));
    assert!(header.contains("SameSite=Lax"));
    header
        .split(';')
        .next()
        .expect("cookie pair")
        .split_once('=')
        .expect("cookie value")
        .1
        .to_owned()
}

async fn json_body(response: axum::response::Response) -> Value {
    let bytes = to_bytes(response.into_body(), 64 * 1024)
        .await
        .expect("response body");
    serde_json::from_slice(&bytes).expect("JSON response")
}

async fn get(app: &axum::Router, path: &str, cookie: &str) -> axum::response::Response {
    call(
        app.clone(),
        HttpRequest::builder()
            .method("GET")
            .uri(path)
            .header(header::COOKIE, format!("exoroute_key_session={cookie}"))
            .body(Body::empty())
            .expect("request"),
    )
    .await
}

fn log(id: &str, key_id: &str, model: &str, status: i64) -> RequestLogRecord {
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
        status,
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

fn emit_usage(state: &AppState, key_id: &str, model: &str, succeeded: bool) {
    let analytics = state.telemetry().start_request(key_id.to_owned());
    analytics.set_requested_model(Some(model));
    analytics.set_token_usage(Some(100), Some(20));
    analytics.finish(succeeded);
    state.telemetry().record_api_key_usage(key_id.to_owned());
}

#[tokio::test]
async fn valid_key_login_session_and_stats_are_scoped() {
    let (database, state) = fixture().await;
    emit_usage(&state, "key-a", "model-a", true);
    state.enqueue_request_log(log("log-a", "key-a", "model-a", 200));
    state
        .telemetry()
        .flush()
        .await
        .expect("flush telemetry before stats");
    let app = super::router(&state).with_state(state.clone());

    let response = login(&app, TOKEN_A).await;
    assert_eq!(response.status(), StatusCode::OK);
    let cookie = session_cookie(&response);
    let body = json_body(response).await;
    assert_eq!(body["authenticated"], true);
    assert_eq!(body["key"]["id"], "key-a");
    assert!(
        !serde_json::to_string(&body)
            .expect("body")
            .contains(TOKEN_A)
    );

    let session = json_body(get(&app, "/api/v1/key-portal/session", &cookie).await).await;
    assert_eq!(session["key"]["id"], "key-a");
    let stats = json_body(get(&app, "/api/v1/key-portal/stats?range=7d", &cookie).await).await;
    assert_eq!(stats["key"]["id"], "key-a");
    assert_eq!(stats["summary"]["total_requests"], 1);
    assert_eq!(stats["recent_requests"].as_array().map(Vec::len), Some(1));
    assert_eq!(stats["recent_requests"][0]["model"], "model-a");
    drop(database);
}

#[tokio::test]
async fn invalid_revoked_and_disabled_keys_are_rejected() {
    let (database, state) = fixture().await;
    let app = super::router(&state).with_state(state.clone());
    assert_eq!(
        login(&app, "exo_bad").await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(login(&app, "").await.status(), StatusCode::UNAUTHORIZED);

    let key_id = "key-a".to_owned();
    state
        .db()
        .write(move |transaction| {
            let mut record = transaction
                .get::<crate::infra::storage::Record>(
                    crate::infra::storage::Table::ApiKeys,
                    &key_id,
                )?
                .expect("key exists");
            record.insert("enabled", crate::infra::storage::Field::Bool(false));
            transaction.put(crate::infra::storage::Table::ApiKeys, &key_id, &record)
        })
        .await
        .expect("disable key");
    assert_eq!(
        login(&app, TOKEN_A).await.status(),
        StatusCode::UNAUTHORIZED
    );
    drop(database);
}

#[tokio::test]
async fn key_portal_cookie_cannot_reach_admin_routes() {
    let (_database, state) = fixture().await;
    let key_portal = super::router(&state).with_state(state.clone());
    let cookie = session_cookie(&login(&key_portal, TOKEN_A).await);
    let admin = admin_router(state.clone()).with_state(state.clone());
    for path in [
        "/api/v1/admin/api-keys",
        "/api/v1/admin/providers",
        "/api/v1/admin/overview",
    ] {
        let response = call(
            admin.clone(),
            HttpRequest::builder()
                .uri(path)
                .header(header::COOKIE, format!("exoroute_key_session={cookie}"))
                .body(Body::empty())
                .expect("admin request"),
        )
        .await;
        assert!(
            matches!(
                response.status(),
                StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN
            ),
            "key cookie reached {path}: {}",
            response.status()
        );
    }
}

#[tokio::test]
async fn stats_never_leak_another_keys_requests() {
    let (database, state) = fixture().await;
    emit_usage(&state, "key-a", "model-a", true);
    emit_usage(&state, "key-a", "model-a", true);
    state.enqueue_request_log(log("log-a1", "key-a", "model-a", 200));
    state.enqueue_request_log(log("log-a2", "key-a", "model-a", 200));
    emit_usage(&state, "key-b", "secret-model-b", false);
    state.enqueue_request_log(log("log-b1", "key-b", "secret-model-b", 500));
    state
        .telemetry()
        .flush()
        .await
        .expect("flush telemetry before stats");
    let app = super::router(&state).with_state(state.clone());
    let cookie = session_cookie(&login(&app, TOKEN_A).await);
    let stats = json_body(get(&app, "/api/v1/key-portal/stats", &cookie).await).await;
    assert_eq!(stats["summary"]["total_requests"], 2);
    let recent = stats["recent_requests"].as_array().expect("recent array");
    assert_eq!(recent.len(), 2);
    assert!(recent.iter().all(|row| row["model"] != "secret-model-b"));
    let rendered = serde_json::to_string(&stats).expect("render stats");
    assert!(!rendered.contains("secret-model-b"));
    drop(database);
}

#[tokio::test]
async fn disabling_after_login_immediately_invalidates_session() {
    let (database, state) = fixture().await;
    let app = super::router(&state).with_state(state.clone());
    let cookie = session_cookie(&login(&app, TOKEN_A).await);
    assert_eq!(
        get(&app, "/api/v1/key-portal/session", &cookie)
            .await
            .status(),
        StatusCode::OK
    );
    let key_id = "key-a".to_owned();
    state
        .db()
        .write(move |transaction| {
            let mut record = transaction
                .get::<crate::infra::storage::Record>(
                    crate::infra::storage::Table::ApiKeys,
                    &key_id,
                )?
                .expect("key exists");
            record.insert("enabled", crate::infra::storage::Field::Bool(false));
            transaction.put(crate::infra::storage::Table::ApiKeys, &key_id, &record)
        })
        .await
        .expect("disable key");
    assert_eq!(
        get(&app, "/api/v1/key-portal/session", &cookie)
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        get(&app, "/api/v1/key-portal/stats", &cookie)
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    drop(database);
}

#[tokio::test]
async fn logout_clears_the_portal_cookie() {
    let (_database, state) = fixture().await;
    let app = super::router(&state).with_state(state.clone());
    let response = call(
        app,
        HttpRequest::builder()
            .method("POST")
            .uri("/api/v1/key-portal/logout")
            .header(header::HOST, "localhost")
            .header(header::ORIGIN, "http://localhost")
            .body(Body::empty())
            .expect("logout request"),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let header = response
        .headers()
        .get(header::SET_COOKIE)
        .expect("clear cookie")
        .to_str()
        .expect("cookie text");
    assert!(header.starts_with("exoroute_key_session=;"));
    assert_eq!(json_body(response).await["authenticated"], false);
}

#[tokio::test]
async fn missing_signing_secret_fails_closed() {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.master_key = None;
    config.admin_key = None;
    let state = AppState::new(config, database.db.clone());
    seed_api_key(&database.db, "key-a", "Key A", TOKEN_A)
        .await
        .expect("seed key");
    let app = super::router(&state).with_state(state.clone());
    let response = login(&app, TOKEN_A).await;
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert!(response.headers().get(header::SET_COOKIE).is_none());

    let forged = get(
        &app,
        "/api/v1/key-portal/session",
        "eyJ2IjoxLCJrIjoia2V5LWEiLCJlIjo5OTk5OTk5OTk5LCJuIjoibm9uY2UiLCJ0IjoiMDEyMzQ1Njc4In0.bad",
    )
    .await;
    assert_eq!(forged.status(), StatusCode::UNAUTHORIZED);
    drop(database);
}

#[tokio::test]
async fn logout_revokes_a_copied_cookie() {
    let (_database, state) = fixture().await;
    let app = super::router(&state).with_state(state.clone());
    let cookie = session_cookie(&login(&app, TOKEN_A).await);
    assert_eq!(
        get(&app, "/api/v1/key-portal/session", &cookie)
            .await
            .status(),
        StatusCode::OK
    );
    let logout = call(
        app.clone(),
        HttpRequest::builder()
            .method("POST")
            .uri("/api/v1/key-portal/logout")
            .header(header::HOST, "localhost")
            .header(header::ORIGIN, "http://localhost")
            .header(header::COOKIE, format!("exoroute_key_session={cookie}"))
            .body(Body::empty())
            .expect("logout request"),
    )
    .await;
    assert_eq!(logout.status(), StatusCode::OK);
    assert_eq!(
        get(&app, "/api/v1/key-portal/session", &cookie)
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        get(&app, "/api/v1/key-portal/stats", &cookie)
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn key_portal_rate_limit_is_independent_from_admin_login() {
    let (_database, state) = fixture().await;
    let portal = super::router(&state).with_state(state.clone());
    let mut saw_limit = false;
    for _ in 0..8 {
        let status = login(&portal, "exo_bad").await.status();
        if status == StatusCode::TOO_MANY_REQUESTS {
            saw_limit = true;
            break;
        }
    }
    assert!(saw_limit, "key portal limiter was not exhausted");
    let peer = "127.0.0.1";
    assert!(
        state.admin.admin_login_limiter.check(peer).allowed,
        "admin login limiter must be untouched by key portal attempts"
    );
}

#[tokio::test]
async fn authenticated_responses_have_no_store_and_scoped_cookie_path() {
    let (_database, state) = fixture().await;
    let app = super::router(&state).with_state(state.clone());
    let login_response = login(&app, TOKEN_A).await;
    assert_eq!(
        login_response
            .headers()
            .get(header::CACHE_CONTROL)
            .and_then(|value| value.to_str().ok()),
        Some("no-store")
    );
    let set_cookie = login_response
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|value| value.to_str().ok())
        .expect("session cookie");
    assert!(set_cookie.contains("Path=/api/v1/key-portal"));
    assert!(set_cookie.contains("HttpOnly"));
    assert!(set_cookie.contains("SameSite=Lax"));
    let cookie = session_cookie(&login_response);

    for path in ["/api/v1/key-portal/session", "/api/v1/key-portal/stats"] {
        let response = get(&app, path, &cookie).await;
        assert_eq!(
            response
                .headers()
                .get(header::CACHE_CONTROL)
                .and_then(|value| value.to_str().ok()),
            Some("no-store"),
            "missing no-store on {path}"
        );
    }
    let logout = call(
        app.clone(),
        HttpRequest::builder()
            .method("POST")
            .uri("/api/v1/key-portal/logout")
            .header(header::HOST, "localhost")
            .header(header::ORIGIN, "http://localhost")
            .header(header::COOKIE, format!("exoroute_key_session={cookie}"))
            .body(Body::empty())
            .expect("logout request"),
    )
    .await;
    assert_eq!(
        logout
            .headers()
            .get(header::CACHE_CONTROL)
            .and_then(|value| value.to_str().ok()),
        Some("no-store")
    );
    let clear = logout
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|value| value.to_str().ok())
        .expect("clear cookie");
    assert!(clear.contains("Path=/api/v1/key-portal"));
}

#[tokio::test]
async fn rotating_an_api_key_invalidates_old_tokens_and_existing_sessions() {
    let (_database, state) = fixture().await;
    let portal = super::router(&state).with_state(state.clone());
    let old_session = session_cookie(&login(&portal, TOKEN_A).await);
    assert_eq!(
        get(&portal, "/api/v1/key-portal/session", &old_session)
            .await
            .status(),
        StatusCode::OK
    );

    let Json(body) = rotate_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        Path("key-a".to_owned()),
    )
    .await
    .expect("rotate key");
    let new_token = body["token"].as_str().expect("new token").to_owned();
    assert_eq!(body["id"], "key-a");
    assert_eq!(body["name"], "Key A");
    assert_ne!(new_token, TOKEN_A);
    assert_eq!(body["key"], new_token);
    assert!(
        body["prefix"]
            .as_str()
            .is_some_and(|prefix| prefix.starts_with("exo_"))
    );

    assert_eq!(
        login(&portal, TOKEN_A).await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(login(&portal, &new_token).await.status(), StatusCode::OK);
    assert_eq!(
        get(&portal, "/api/v1/key-portal/session", &old_session)
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );

    // The gateway authenticates the same rotated token through the public API.
    let app = app_router(state.clone());
    for (token, expected) in [
        (TOKEN_A, StatusCode::UNAUTHORIZED),
        (new_token.as_str(), StatusCode::OK),
    ] {
        let response = call(
            app.clone(),
            HttpRequest::builder()
                .uri("/v1/models")
                .header(header::AUTHORIZATION, format!("Bearer {token}"))
                .body(Body::empty())
                .expect("gateway request"),
        )
        .await;
        assert_eq!(response.status(), expected, "gateway token {token}");
    }
}

#[tokio::test]
async fn invalid_or_unknown_stats_range_is_rejected() {
    let (_database, state) = fixture().await;
    let portal = super::router(&state).with_state(state.clone());
    let cookie = session_cookie(&login(&portal, TOKEN_A).await);
    for path in [
        "/api/v1/key-portal/stats?range=1h",
        "/api/v1/key-portal/stats?bogus=1",
    ] {
        assert_eq!(
            get(&portal, path, &cookie).await.status(),
            StatusCode::BAD_REQUEST
        );
    }
    assert_eq!(
        get(&portal, "/api/v1/key-portal/stats?range=30d", &cookie)
            .await
            .status(),
        StatusCode::OK
    );
}

#[tokio::test]
async fn missing_and_disabled_keys_return_the_same_unauthorized_response() {
    let (database, state) = fixture().await;
    let portal = super::router(&state).with_state(state.clone());
    let missing = json_body(login(&portal, "exo_missing").await).await;
    let key_id = "key-a".to_owned();
    state
        .db()
        .write(move |transaction| {
            let mut record = transaction
                .get::<crate::infra::storage::Record>(
                    crate::infra::storage::Table::ApiKeys,
                    &key_id,
                )?
                .expect("key exists");
            record.insert("enabled", crate::infra::storage::Field::Bool(false));
            transaction.put(crate::infra::storage::Table::ApiKeys, &key_id, &record)
        })
        .await
        .expect("disable key");
    let disabled = json_body(login(&portal, TOKEN_A).await).await;
    assert_eq!(missing, disabled);
    drop(database);
}

#[tokio::test]
async fn expired_key_is_rejected_and_export_ignores_client_id() {
    let (_database, state) = fixture().await;
    let portal = super::router(&state).with_state(state.clone());
    let key_id = "key-a".to_owned();
    state
        .db()
        .write(move |transaction| {
            let mut record = transaction
                .get::<crate::infra::storage::Record>(
                    crate::infra::storage::Table::ApiKeys,
                    &key_id,
                )?
                .expect("key exists");
            record.insert(
                "expires_at",
                crate::infra::storage::Field::Text("2020-01-01T00:00:00Z".to_owned()),
            );
            transaction.put(crate::infra::storage::Table::ApiKeys, &key_id, &record)
        })
        .await
        .expect("expire key");
    assert_eq!(
        login(&portal, TOKEN_A).await.status(),
        StatusCode::UNAUTHORIZED
    );

    // Restore a live key and prove the portal export never trusts `?id=`.
    let key_id = "key-a".to_owned();
    state
        .db()
        .write(move |transaction| {
            let mut record = transaction
                .get::<crate::infra::storage::Record>(
                    crate::infra::storage::Table::ApiKeys,
                    &key_id,
                )?
                .expect("key exists");
            record.insert("expires_at", crate::infra::storage::Field::Null);
            transaction.put(crate::infra::storage::Table::ApiKeys, &key_id, &record)
        })
        .await
        .expect("restore key");
    let cookie = session_cookie(&login(&portal, TOKEN_A).await);
    let session = json_body(get(&portal, "/api/v1/key-portal/session", &cookie).await).await;
    assert!(session["key"]["max_cost_micro_usd"].is_null());
    assert_eq!(session["key"]["spent_cost_micro_usd"], json!(0));

    let response = get(
        &portal,
        "/api/v1/key-portal/export?format=json&range=7d&id=key-b",
        &cookie,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = json_body(response).await;
    assert_eq!(body["key"]["id"], json!("key-a"));
}

#[tokio::test]
async fn disabled_or_rotated_key_cannot_export_usage_after_login() {
    let (database, state) = fixture().await;
    let portal = super::router(&state).with_state(state.clone());
    let cookie = session_cookie(&login(&portal, TOKEN_A).await);
    assert_eq!(
        get(
            &portal,
            "/api/v1/key-portal/export?format=json&range=7d",
            &cookie
        )
        .await
        .status(),
        StatusCode::OK
    );

    // Disabling the key after login must revoke export immediately, exactly
    // like session/stats.
    let key_id = "key-a".to_owned();
    state
        .db()
        .write(move |transaction| {
            let mut record = transaction
                .get::<crate::infra::storage::Record>(
                    crate::infra::storage::Table::ApiKeys,
                    &key_id,
                )?
                .expect("key exists");
            record.insert("enabled", crate::infra::storage::Field::Bool(false));
            transaction.put(crate::infra::storage::Table::ApiKeys, &key_id, &record)
        })
        .await
        .expect("disable key");
    assert_eq!(
        get(
            &portal,
            "/api/v1/key-portal/export?format=json&range=7d",
            &cookie
        )
        .await
        .status(),
        StatusCode::UNAUTHORIZED
    );

    // Re-enable, then rotation must also invalidate the old session token.
    let key_id = "key-a".to_owned();
    state
        .db()
        .write(move |transaction| {
            let mut record = transaction
                .get::<crate::infra::storage::Record>(
                    crate::infra::storage::Table::ApiKeys,
                    &key_id,
                )?
                .expect("key exists");
            record.insert("enabled", crate::infra::storage::Field::Bool(true));
            transaction.put(crate::infra::storage::Table::ApiKeys, &key_id, &record)
        })
        .await
        .expect("re-enable key");
    let Json(_) = rotate_api_key(
        State(state.admin.clone()),
        State(state.telemetry_handle()),
        Path("key-a".to_owned()),
    )
    .await
    .expect("rotate key");
    assert_eq!(
        get(
            &portal,
            "/api/v1/key-portal/export?format=json&range=7d",
            &cookie
        )
        .await
        .status(),
        StatusCode::UNAUTHORIZED
    );
    drop(database);
}

#[test]
fn csv_cells_neutralize_formula_injection() {
    for raw in [
        "=2+5+cmd|' /C calc'!A0",
        "+2+5+cmd|' /C calc'!A0",
        "-2+5+cmd|' /C calc'!A0",
        "@2+5+cmd|' /C calc'!A0",
        "|2+5",
        "%2+5",
        "  =SUM(A1:A9)",
        "\t=SUM(A1:A9)",
        "\r=SUM(A1:A9)",
        "=with,comma",
    ] {
        let cell = super::export::csv_cell(raw);
        assert!(
            cell.starts_with('\'') || cell.starts_with("\"'"),
            "formula-like cell {raw:?} was not neutralized: {cell:?}"
        );
    }
    assert_eq!(super::export::csv_cell("plain-model"), "plain-model");
    assert_eq!(super::export::csv_cell("has,comma"), "\"has,comma\"");
    assert_eq!(super::export::csv_cell("say \"hi\""), "\"say \"\"hi\"\"\"");
}

#[tokio::test]
async fn export_and_recent_requests_find_rows_beyond_the_first_table_page() {
    let (database, state) = fixture().await;
    // 600 rows for another key crowd key-a's rows out of the first 512
    // primary-table keys; the per-key index must still find key-a's rows.
    for index in 0..600 {
        state.enqueue_request_log(log(&format!("log-b{index:04}"), "key-b", "model-b", 200));
    }
    state.enqueue_request_log(log("log-a-late", "key-a", "model-a-late", 200));
    state.telemetry().flush().await.expect("flush telemetry");
    let rows = export_rows(&state.admin, "key-a")
        .await
        .expect("export rows for key-a");
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["model"], "model-a-late");

    let portal = super::router(&state).with_state(state.clone());
    let cookie = session_cookie(&login(&portal, TOKEN_A).await);
    let stats = json_body(get(&portal, "/api/v1/key-portal/stats", &cookie).await).await;
    let recent = stats["recent_requests"].as_array().expect("recent array");
    assert_eq!(recent.len(), 1);
    assert_eq!(recent[0]["model"], "model-a-late");
    drop(database);
}

#[tokio::test]
async fn logged_out_cookie_stays_revoked_across_restart() {
    let (database, state) = fixture().await;
    let portal = super::router(&state).with_state(state.clone());
    let cookie = session_cookie(&login(&portal, TOKEN_A).await);
    assert_eq!(
        get(&portal, "/api/v1/key-portal/session", &cookie)
            .await
            .status(),
        StatusCode::OK
    );
    let logout = call(
        portal.clone(),
        HttpRequest::builder()
            .method("POST")
            .uri("/api/v1/key-portal/logout")
            .header(header::HOST, "localhost")
            .header(header::ORIGIN, "http://localhost")
            .header(header::COOKIE, format!("exoroute_key_session={cookie}"))
            .body(Body::empty())
            .expect("logout request"),
    )
    .await;
    assert_eq!(logout.status(), StatusCode::OK);

    // A fresh runtime over the same database (restart) must still reject
    // the copied cookie: the revocation is durable now.
    let restarted = AppState::new(database.config(), database.db.clone());
    let portal_after_restart = super::router(&state).with_state(restarted);
    assert_eq!(
        get(&portal_after_restart, "/api/v1/key-portal/session", &cookie)
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
}

fn signed_cookie(secret: &[u8; 32], nonce: &str) -> String {
    let payload = super::session::SessionPayload {
        v: 1,
        k: "key-a".to_owned(),
        e: super::session::unix_seconds() + 3_600,
        n: nonce.to_owned(),
        t: "t".to_owned(),
    };
    super::session::encode_session(&payload, secret).expect("encode session")
}

fn cookie_headers(token: &str) -> axum::http::HeaderMap {
    let mut headers = axum::http::HeaderMap::new();
    headers.insert(
        header::COOKIE,
        axum::http::HeaderValue::from_str(&format!("{}={token}", super::session::COOKIE_NAME))
            .expect("cookie"),
    );
    headers
}

async fn portal_state_with_master_key() -> (TestDatabase, AppState, [u8; 32]) {
    let database = TestDatabase::open().await;
    let master = [7_u8; 32];
    let mut config = database.config();
    config.master_key = Some(master);
    let state = AppState::new(config, database.db.clone());
    (database, state, master)
}

#[tokio::test]
async fn cookies_signed_with_the_raw_master_key_are_no_longer_accepted() {
    use super::session::{derive_cookie_signing_key, session_payload};
    let (_database, state, master) = portal_state_with_master_key().await;
    let legacy = signed_cookie(&master, "legacy-session");
    assert!(
        session_payload(&state.admin, &cookie_headers(&legacy))
            .await
            .is_none()
    );
    let current = signed_cookie(&derive_cookie_signing_key(&master), "current-session");
    assert!(
        session_payload(&state.admin, &cookie_headers(&current))
            .await
            .is_some()
    );
    assert_ne!(
        derive_cookie_signing_key(&master),
        master,
        "the signing key is derived, not the master key"
    );
}

#[tokio::test]
async fn unreadable_revocation_state_refuses_the_session() {
    use super::session::{derive_cookie_signing_key, session_payload};
    let (database, state, master) = portal_state_with_master_key().await;
    database
        .db
        .write(|transaction| {
            transaction.put_raw(
                crate::infra::storage::Table::KeyPortalRevokedSessions,
                "broken-session",
                &[0xff, 0x00, 0x13, 0x37],
            )
        })
        .await
        .expect("damage one revocation row");
    let token = signed_cookie(&derive_cookie_signing_key(&master), "broken-session");
    assert!(
        session_payload(&state.admin, &cookie_headers(&token))
            .await
            .is_none()
    );
}

#[tokio::test]
async fn a_logout_that_cannot_persist_the_revocation_does_not_report_success() {
    use super::session::derive_cookie_signing_key;
    let (_database, state, master) = portal_state_with_master_key().await;
    // A nonce longer than the storage key limit makes the revocation write fail.
    let overlong = "n".repeat(501);
    let token = signed_cookie(&derive_cookie_signing_key(&master), &overlong);
    let request = HttpRequest::builder()
        .method("POST")
        .uri("/api/v1/key-portal/logout")
        .header(header::HOST, "localhost:8686")
        .header(header::ORIGIN, "http://localhost:8686")
        .header(
            header::COOKIE,
            format!("{}={token}", super::session::COOKIE_NAME),
        )
        .body(Body::empty())
        .expect("logout request");
    let response = super::handlers::logout(State(state.admin.clone()), request).await;
    assert_eq!(
        response.status(),
        axum::http::StatusCode::SERVICE_UNAVAILABLE
    );
    assert!(
        response.headers().get(header::SET_COOKIE).is_none(),
        "the cookie stays so the logout can be retried"
    );
}

#[tokio::test]
async fn logout_revokes_the_session_durably_and_sweep_removes_only_expired_rows() {
    use super::session::{derive_cookie_signing_key, session_payload, sweep_expired_revocations};
    use crate::infra::storage::{Field, Record, Table};
    let (database, state, master) = portal_state_with_master_key().await;
    let token = signed_cookie(&derive_cookie_signing_key(&master), "ending-session");
    let request = HttpRequest::builder()
        .method("POST")
        .uri("/api/v1/key-portal/logout")
        .header(header::HOST, "localhost:8686")
        .header(header::ORIGIN, "http://localhost:8686")
        .header(
            header::COOKIE,
            format!("{}={token}", super::session::COOKIE_NAME),
        )
        .body(Body::empty())
        .expect("logout request");
    let response = super::handlers::logout(State(state.admin.clone()), request).await;
    assert_eq!(response.status(), axum::http::StatusCode::OK);
    // Even with the in-memory list cleared, the durable row keeps it rejected.
    state
        .admin
        .key_portal_revoked
        .write()
        .expect("lock")
        .clear();
    assert!(
        session_payload(&state.admin, &cookie_headers(&token))
            .await
            .is_none()
    );

    // 300 expired rows and 5 live rows: one sweep handles at most 256 rows.
    database
        .db
        .write(|transaction| {
            for index in 0..300 {
                transaction.put(
                    Table::KeyPortalRevokedSessions,
                    &format!("expired-{index:03}"),
                    &Record::new().with("expires_at", Field::I64(1)),
                )?;
            }
            for index in 0..5 {
                transaction.put(
                    Table::KeyPortalRevokedSessions,
                    &format!("live-{index}"),
                    &Record::new().with("expires_at", Field::I64(i64::MAX / 2)),
                )?;
            }
            Ok(())
        })
        .await
        .expect("seed revocations");
    let first = sweep_expired_revocations(&state.admin)
        .await
        .expect("first sweep");
    let second = sweep_expired_revocations(&state.admin)
        .await
        .expect("second sweep");
    assert_eq!(first + second, 300);
    let (expired_left, live_left): (Option<Record>, Option<Record>) = database
        .db
        .read(|transaction| {
            Ok((
                transaction.get(Table::KeyPortalRevokedSessions, "expired-000")?,
                transaction.get(Table::KeyPortalRevokedSessions, "live-0")?,
            ))
        })
        .await
        .expect("read rows");
    assert!(expired_left.is_none(), "expired rows are removed");
    assert!(live_left.is_some(), "live revocations are kept");
}
