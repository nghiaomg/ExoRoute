use super::audit::SettingsAuditQuery;
use super::*;
use crate::{
    config::GatewayResourceLimits,
    infra::db::settings_audit::{
        FieldChange, SettingsAction, SettingsAuditEntry, SettingsScope, append_entry,
        list_settings_audit,
    },
    infra::db::{load_gateway_resource_limits, load_operational_settings},
    state::{AppState, SettingsService},
    support::test_support::TestDatabase,
};
use axum::extract::Query;
use serde_json::json;

fn operational_body(expected_revision: i64, request_log_max_rows: u64) -> OperationalSettingsInput {
    serde_json::from_value(json!({
        "connect_timeout_ms": 10_000,
        "request_timeout_ms": 300_000,
        "stream_idle_timeout_ms": 120_000,
        "circuit_breaker_enabled": true,
        "circuit_breaker_threshold": 5,
        "circuit_breaker_cooldown_seconds": 30,
        "gateway_max_in_flight": 64,
        "upstream_response_limit_mib": 16,
        "admin_api_max_requests": 300,
        "admin_api_window_seconds": 60,
        "gateway_key_capacity": 5000,
        "gateway_key_refill_tokens": 1,
        "gateway_key_refill_interval_ms": 1,
        "request_log_retention_days": 30,
        "request_log_max_rows": request_log_max_rows,
        "expected_revision": expected_revision,
    }))
    .expect("operational settings body")
}

async fn current_revision(state: &AppState) -> i64 {
    load_operational_settings(state.db())
        .await
        .expect("load operational settings")
        .revision
}

async fn audit(state: &AppState) -> Vec<SettingsAuditEntry> {
    list_settings_audit(state.db(), None, 100)
        .await
        .expect("list settings audit")
}

#[tokio::test]
async fn operational_save_records_the_changed_field_only() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let revision = current_revision(&state).await;

    update_operational_settings(
        State(SettingsService::from_app_state(&state)),
        Json(operational_body(revision, 99_000)),
    )
    .await
    .map(|_| ())
    .expect("save operational settings");

    let entries = audit(&state).await;
    assert_eq!(entries.len(), 1);
    let entry = &entries[0];
    assert_eq!(entry.scope, "operational");
    assert_eq!(entry.action, "save");
    assert_eq!(entry.revision, Some(revision + 1));
    let change = entry
        .changes
        .iter()
        .find(|change| change.field == "request_log_max_rows")
        .expect("row limit change is recorded");
    assert_eq!(change.after.as_deref(), Some("99000"));
    assert!(
        entry
            .changes
            .iter()
            .all(|change| change.field != "connect_timeout_ms")
    );
    assert!(
        entry
            .changes
            .iter()
            .all(|change| change.field != "revision")
    );
}

#[tokio::test]
async fn unchanged_operational_save_writes_no_audit_entry() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let revision = current_revision(&state).await;
    update_operational_settings(
        State(SettingsService::from_app_state(&state)),
        Json(operational_body(revision, 99_000)),
    )
    .await
    .map(|_| ())
    .expect("first save");
    let revision = current_revision(&state).await;
    update_operational_settings(
        State(SettingsService::from_app_state(&state)),
        Json(operational_body(revision, 99_000)),
    )
    .await
    .map(|_| ())
    .expect("save with no value change");

    assert_eq!(audit(&state).await.len(), 1);
}

#[tokio::test]
async fn operational_reset_is_recorded_as_a_reset() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let revision = current_revision(&state).await;
    update_operational_settings(
        State(SettingsService::from_app_state(&state)),
        Json(operational_body(revision, 99_000)),
    )
    .await
    .map(|_| ())
    .expect("save before reset");
    let revision = current_revision(&state).await;
    let reset: ResetOperationalSettingsInput =
        serde_json::from_value(json!({ "expected_revision": revision })).expect("reset body");
    reset_operational_settings(State(SettingsService::from_app_state(&state)), Json(reset))
        .await
        .map(|_| ())
        .expect("reset operational settings");

    let entries = audit(&state).await;
    assert_eq!(entries[0].action, "reset");
    assert_eq!(entries[0].revision, Some(revision + 1));
    assert!(
        entries[0]
            .changes
            .iter()
            .any(|change| change.field == "request_log_max_rows"
                && change.after.as_deref() == Some("100000"))
    );
}

#[tokio::test]
async fn output_style_and_resource_limit_saves_are_recorded() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());

    let styles: OutputStylesInput = serde_json::from_value(json!({
        "styles": [{ "id": "terse-prose", "level": "lite" }],
        "expected_revision": SettingsService::from_app_state(&state).runtime.output_styles().revision,
    }))
    .expect("output styles body");
    update_output_styles(State(SettingsService::from_app_state(&state)), Json(styles))
        .await
        .map(|_| ())
        .expect("save output styles");

    let limits = GatewayResourceLimits::default();
    let input: GatewayResourceLimitsInput = serde_json::from_value(json!({
        "gateway_body_limit_mib": 15,
        "gateway_body_processing_concurrency": limits.gateway_body_processing_concurrency,
        "sse_frame_limit_kib": 1024,
        "sse_buffer_limit_kib": 2048,
        "provider_max_concurrency": limits.provider_max_concurrency,
        "confirm_unlimited_provider_concurrency": false,
    }))
    .expect("resource limits body");
    update_gateway_resource_limits(State(SettingsService::from_app_state(&state)), Json(input))
        .await
        .map(|_| ())
        .expect("save resource limits");
    assert_eq!(
        load_gateway_resource_limits(state.db())
            .await
            .expect("load limits")
            .gateway_body_limit_bytes,
        15 * 1024 * 1024
    );

    let entries = audit(&state).await;
    let scopes: Vec<&str> = entries.iter().map(|entry| entry.scope.as_str()).collect();
    assert!(scopes.contains(&"output_styles"));
    assert!(scopes.contains(&"gateway_resource_limits"));
    let limits_entry = entries
        .iter()
        .find(|entry| entry.scope == "gateway_resource_limits")
        .expect("limits entry");
    assert_eq!(limits_entry.revision, None);
    assert!(
        limits_entry
            .changes
            .iter()
            .any(|change| change.field == "gateway_body_limit_bytes")
    );
}

#[tokio::test]
async fn history_keeps_the_newest_entries_and_pages_newest_first() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let total = SETTINGS_AUDIT_RETENTION_FOR_TEST + 1;
    database
        .db
        .write(move |transaction| {
            for index in 0..total {
                let change = FieldChange {
                    field: "request_log_max_rows".to_owned(),
                    before: Some("1".to_owned()),
                    after: Some(index.to_string()),
                };
                append_entry(
                    transaction,
                    SettingsScope::Operational,
                    SettingsAction::Save,
                    Some(index + 1),
                    std::slice::from_ref(&change),
                )?;
            }
            Ok(())
        })
        .await
        .expect("append audit entries");

    let mut seen = 0;
    let mut before = None;
    let mut sequences = Vec::new();
    loop {
        let page = get_settings_audit(
            State(SettingsService::from_app_state(&state)),
            Query(SettingsAuditQuery {
                limit: Some(100),
                before,
            }),
        )
        .await
        .map(|Json(value)| value)
        .expect("read audit page");
        let entries = page["entries"].as_array().expect("entries").clone();
        seen += entries.len();
        sequences.extend(
            entries
                .iter()
                .filter_map(|entry| entry["sequence"].as_i64()),
        );
        match page["next_before"].as_i64() {
            Some(next) => before = Some(next),
            None => break,
        }
    }
    assert_eq!(seen, SETTINGS_AUDIT_RETENTION_FOR_TEST as usize);
    assert_eq!(sequences.first(), Some(&total));
    assert_eq!(
        sequences.last(),
        Some(&(total - SETTINGS_AUDIT_RETENTION_FOR_TEST + 1))
    );
    assert!(sequences.windows(2).all(|pair| pair[0] > pair[1]));
}

const SETTINGS_AUDIT_RETENTION_FOR_TEST: i64 =
    crate::infra::db::settings_audit::SETTINGS_AUDIT_RETENTION;

#[tokio::test]
async fn validation_checks_without_writing() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let revision = current_revision(&state).await;

    let valid = validate_operational_settings(
        State(SettingsService::from_app_state(&state)),
        Json(operational_body(revision, 99_000)),
    )
    .await
    .map(|Json(value)| value)
    .expect("valid settings pass the check");
    assert_eq!(valid["valid"], true);

    let invalid = validate_operational_settings(
        State(SettingsService::from_app_state(&state)),
        Json(operational_body(revision, 0)),
    )
    .await
    .expect_err("zero row limit is rejected");
    assert_eq!(invalid.0, StatusCode::BAD_REQUEST);

    assert_eq!(current_revision(&state).await, revision);
    assert!(audit(&state).await.is_empty());
}

#[tokio::test]
async fn audit_query_rejects_out_of_range_pages() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    for query in [
        SettingsAuditQuery {
            limit: Some(0),
            before: None,
        },
        SettingsAuditQuery {
            limit: Some(101),
            before: None,
        },
        SettingsAuditQuery {
            limit: None,
            before: Some(0),
        },
    ] {
        let (status, _) =
            get_settings_audit(State(SettingsService::from_app_state(&state)), Query(query))
                .await
                .expect_err("out-of-range page is rejected");
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
}
