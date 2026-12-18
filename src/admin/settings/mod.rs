use super::*;
#[cfg(test)]
use crate::config::GatewayResourceLimits;
#[cfg(test)]
use crate::support::output_styles::{
    self as output_style_support, OutputStyleLevel, OutputStyleSelection,
};

mod models;
mod operational;
mod output_styles;
mod resource_limits;
#[cfg(test)]
use models::OutputStyleInputEntry;
use models::{
    GatewayResourceLimitsInput, OperationalSettingsInput, OutputStylesInput,
    ResetOperationalSettingsInput, ResetOutputStylesInput,
};
pub(super) use operational::{
    get_operational_settings, reset_operational_settings, update_operational_settings,
};
pub(super) use output_styles::{get_output_styles, reset_output_styles, update_output_styles};
pub(super) use resource_limits::{get_gateway_resource_limits, update_gateway_resource_limits};

pub(super) async fn settings(
    State(admin): State<crate::state::AdminRuntime>,
    State(runtime): State<crate::state::RuntimeState>,
) -> ApiResult {
    let state = &admin;
    let stored_auth = crate::infra::db::has_admin_auth(&state.db)
        .await
        .map_err(internal)?;
    let must_change_password = crate::infra::db::admin_password_change_required(&state.db)
        .await
        .map_err(internal)?
        .unwrap_or(false);
    let admin_password_configured = stored_auth || state.admin_key_handle.read().await.is_some();
    let operational = runtime.operational_settings().settings;
    // Only the file name is exposed: the absolute path would leak the OS
    // username and directory layout into screenshots and support logs.
    let database_file_name = state
        .config
        .database_path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "exoroute.lmdb".to_owned());
    Ok(Json(
        json!({"host":state.config.bind.ip().to_string(),"port":state.config.bind.port(),"database_path":database_file_name,"admin_password_configured":admin_password_configured,"must_change_password":must_change_password,"master_key_configured":state.config.master_key.is_some(),"connect_timeout_ms":operational.connect_timeout.as_millis(),"request_timeout_ms":operational.request_timeout.as_millis(),"circuit_breaker_enabled":operational.circuit_breaker_enabled}),
    ))
}

#[cfg(test)]
mod resource_limit_tests {
    use super::*;
    use crate::{state::AppState, support::test_support::TestDatabase};

    fn limits_request(input: GatewayResourceLimitsInput) -> axum::http::Request<axum::body::Body> {
        axum::http::Request::builder()
            .method("PUT")
            .uri("/api/v1/admin/settings/resource-limits")
            .header("content-type", "application/json")
            .body(axum::body::Body::from(
                serde_json::to_vec(&input).expect("encode limits input"),
            ))
            .expect("build limits request")
    }

    fn operational_request(
        input: OperationalSettingsInput,
    ) -> axum::http::Request<axum::body::Body> {
        axum::http::Request::builder()
            .method("PUT")
            .uri("/api/v1/admin/settings/operational")
            .header("content-type", "application/json")
            .body(axum::body::Body::from(
                serde_json::to_vec(&input).expect("encode operational input"),
            ))
            .expect("build operational request")
    }

    fn resource_limits_input(
        provider_max_concurrency: u64,
        confirm_unlimited_provider_concurrency: bool,
        gateway_body_limit_mib: u64,
    ) -> GatewayResourceLimitsInput {
        GatewayResourceLimitsInput {
            gateway_body_limit_mib,
            gateway_body_processing_concurrency: 4,
            sse_frame_limit_kib: 1024,
            sse_buffer_limit_kib: 2048,
            provider_max_concurrency,
            confirm_unlimited_provider_concurrency,
            stream_continuity_enabled: None,
            stream_continuity_max_concurrency: None,
            expected_saved: None,
        }
    }

    #[tokio::test]
    async fn provider_unlimited_requires_acknowledgement_then_persists_and_applies_immediately() {
        let database = TestDatabase::open().await;
        let state = AppState::new(database.config(), database.db.clone());

        let response = update_gateway_resource_limits(
            State(crate::state::SettingsService::from_app_state(&state)),
            limits_request(resource_limits_input(
                GatewayResourceLimits::UNLIMITED_PROVIDER_MAX_CONCURRENCY as u64,
                false,
                16,
            )),
        )
        .await;
        let (status, _) = response.expect_err("unlimited requires explicit confirmation");
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(
            crate::infra::db::load_gateway_resource_limits(state.db())
                .await
                .expect("load unchanged resource limits")
                .provider_max_concurrency,
            GatewayResourceLimits::DEFAULT_PROVIDER_MAX_CONCURRENCY
        );

        // Unlimited transition now also needs step-up; issue a proof first.
        {
            let proof = state
                .admin
                .issue_admin_step_up_proof(
                    "test-family".into(),
                    crate::state::AdminStepUpScope::ResourceLimits,
                )
                .await
                .expect("issue resource step-up proof");
            let mut req = limits_request(resource_limits_input(
                GatewayResourceLimits::UNLIMITED_PROVIDER_MAX_CONCURRENCY as u64,
                true,
                16,
            ));
            req.extensions_mut()
                .insert(crate::state::AdminRequestContext {
                    family_id: "test-family".into(),
                });
            req.headers_mut()
                .insert("x-exoroute-step-up", proof.parse().expect("proof header"));
            update_gateway_resource_limits(
                State(crate::state::SettingsService::from_app_state(&state)),
                req,
            )
            .await
            .map(|_| ())
            .expect("confirmed unlimited setting is saved and applied");
        }
        assert_eq!(
            crate::infra::db::load_gateway_resource_limits(state.db())
                .await
                .expect("load saved resource limits")
                .provider_max_concurrency,
            GatewayResourceLimits::UNLIMITED_PROVIDER_MAX_CONCURRENCY
        );
        assert_eq!(
            state
                .runtime()
                .gateway_resource_limits()
                .provider_max_concurrency,
            GatewayResourceLimits::UNLIMITED_PROVIDER_MAX_CONCURRENCY
        );

        update_gateway_resource_limits(
            State(crate::state::SettingsService::from_app_state(&state)),
            limits_request(resource_limits_input(
                GatewayResourceLimits::UNLIMITED_PROVIDER_MAX_CONCURRENCY as u64,
                false,
                15,
            )),
        )
        .await
        .map(|_| ())
        .expect("unrelated saves do not repeatedly require unlimited confirmation");
        assert_eq!(
            state
                .runtime()
                .gateway_resource_limits()
                .gateway_body_limit_bytes,
            15 * 1024 * 1024
        );

        let mut permits = Vec::with_capacity(64);
        for _ in 0..64 {
            permits.push(
                state
                    .gates
                    .try_provider_permit("provider")
                    .await
                    .expect("confirmed unlimited provider gate admits requests"),
            );
        }
    }

    #[tokio::test]
    async fn continuity_capacity_is_configurable_but_zero_is_rejected() {
        let database = TestDatabase::open().await;
        let state = AppState::new(database.config(), database.db.clone());

        let mut input = resource_limits_input(32, false, 16);
        input.stream_continuity_max_concurrency = Some(64);
        update_gateway_resource_limits(
            State(crate::state::SettingsService::from_app_state(&state)),
            limits_request(input),
        )
        .await
        .map(|_| ())
        .expect("finite continuity capacity is accepted");
        assert_eq!(
            state
                .runtime()
                .gateway_resource_limits()
                .stream_continuity_max_concurrency,
            64
        );

        let mut permits = Vec::with_capacity(64);
        for _ in 0..64 {
            permits.push(
                state
                    .gates
                    .stream_continuity_in_flight
                    .try_acquire_owned()
                    .expect("configured continuity capacity admits work"),
            );
        }
        assert!(
            state
                .gates
                .stream_continuity_in_flight
                .try_acquire_owned()
                .is_none()
        );
        drop(permits);

        let mut invalid = resource_limits_input(32, false, 16);
        invalid.stream_continuity_max_concurrency = Some(0);
        let (status, _) = update_gateway_resource_limits(
            State(crate::state::SettingsService::from_app_state(&state)),
            limits_request(invalid),
        )
        .await
        .expect_err("zero continuity capacity must be rejected");
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(
            crate::infra::db::load_gateway_resource_limits(state.db())
                .await
                .expect("load unchanged resource limits")
                .stream_continuity_max_concurrency,
            64
        );
    }

    #[tokio::test]
    async fn operational_lockout_transition_requires_step_up_proof() {
        let database = TestDatabase::open().await;
        let state = AppState::new(database.config(), database.db.clone());
        let snapshot = state.runtime().operational_settings();
        let payload = json!({
            "connect_timeout_ms": snapshot.settings.connect_timeout.as_millis(),
            "request_timeout_ms": snapshot.settings.request_timeout.as_millis(),
            "stream_idle_timeout_ms": snapshot.settings.stream_idle_timeout.as_millis(),
            "circuit_breaker_enabled": snapshot.settings.circuit_breaker_enabled,
            "circuit_breaker_threshold": snapshot.settings.circuit_breaker_threshold,
            "circuit_breaker_cooldown_seconds": snapshot.settings.circuit_breaker_cooldown.as_secs(),
            "gateway_max_in_flight": 0,
            "confirm_unlimited": true,
            "upstream_response_limit_mib": snapshot.settings.upstream_response_limit_bytes / (1024 * 1024),
            "admin_api_max_requests": 30,
            "admin_api_window_seconds": snapshot.settings.admin_api_window.as_secs(),
            "gateway_key_capacity": snapshot.settings.gateway_key_capacity,
            "gateway_key_refill_tokens": snapshot.settings.gateway_key_refill_tokens,
            "gateway_key_refill_interval_ms": snapshot.settings.gateway_key_refill_interval.as_millis(),
            "request_log_retention_days": snapshot.settings.request_log_retention_days,
            "request_log_max_rows": snapshot.settings.request_log_max_rows,
            "expected_revision": snapshot.revision
        });
        let input: OperationalSettingsInput =
            serde_json::from_value(payload.clone()).expect("operational payload");
        let (status, body) = update_operational_settings(
            State(crate::state::SettingsService::from_app_state(&state)),
            operational_request(input),
        )
        .await
        .expect_err("risky transition without proof must fail");
        assert_eq!(status, StatusCode::FORBIDDEN);
        assert_eq!(body.0["error"]["code"], "admin_reauth_required");
        assert_eq!(
            state.runtime().operational_settings().revision,
            snapshot.revision
        );

        // With a valid one-use proof the same payload applies; replay fails.
        let proof = state
            .admin
            .issue_admin_step_up_proof(
                "test-family".into(),
                crate::state::AdminStepUpScope::OperationalSettings,
            )
            .await
            .expect("issue operational proof");
        let input2: OperationalSettingsInput =
            serde_json::from_value(payload).expect("operational payload 2");
        let mut req = operational_request(input2);
        req.extensions_mut()
            .insert(crate::state::AdminRequestContext {
                family_id: "test-family".into(),
            });
        req.headers_mut()
            .insert("x-exoroute-step-up", proof.parse().expect("proof header"));
        update_operational_settings(
            State(crate::state::SettingsService::from_app_state(&state)),
            req,
        )
        .await
        .map(|_| ())
        .expect("risky transition with proof applies");
        assert_eq!(
            state.runtime().operational_settings().revision,
            snapshot.revision + 1
        );
        assert_eq!(
            state
                .runtime()
                .operational_settings()
                .settings
                .gateway_max_in_flight,
            0
        );
    }

    #[test]
    fn operational_validate_rejects_self_lockout_quota_and_unbounded_key_bucket() {
        let base = crate::config::OperationalSettings::default();
        let mut low = base;
        low.admin_api_max_requests = 1;
        assert!(low.validate().is_err());
        let mut huge_bucket = base;
        huge_bucket.gateway_key_capacity = u32::MAX;
        assert!(huge_bucket.validate().is_err());
        let mut fast_refill = base;
        fast_refill.gateway_key_refill_tokens = 1_000_000;
        fast_refill.gateway_key_refill_interval = std::time::Duration::from_millis(1);
        assert!(fast_refill.validate().is_err());
    }
}

#[cfg(test)]
mod output_styles_settings_tests {
    use super::*;
    use crate::{state::AppState, support::test_support::TestDatabase};

    #[test]
    fn output_styles_input_is_strict_and_normalizes_catalog_order() {
        let input: OutputStylesInput = serde_json::from_value(json!({
            "styles": [
                { "id": "ponytail", "level": "ultra" },
                { "id": "terse-prose", "level": "lite" }
            ],
            "expected_revision": 7
        }))
        .expect("valid output style payload");
        let (styles, revision) = input.into_styles().expect("valid styles");
        assert_eq!(revision, 7);
        assert_eq!(
            styles[0].id,
            output_style_support::OutputStyleId::TerseProse
        );
        assert_eq!(styles[1].id, output_style_support::OutputStyleId::Ponytail);

        assert!(
            serde_json::from_value::<OutputStylesInput>(json!({
                "styles": [],
                "expected_revision": 0,
                "unrecognized": true
            }))
            .is_err()
        );
        for payload in [
            json!({
                "styles": [{ "id": " ponytail", "level": "full" }],
                "expected_revision": 0
            }),
            json!({
                "styles": [{ "id": "unknown", "level": "full" }],
                "expected_revision": 0
            }),
            json!({
                "styles": [{ "id": "ponytail", "level": "unknown" }],
                "expected_revision": 0
            }),
            json!({
                "styles": [
                    { "id": "ponytail", "level": "full" },
                    { "id": "ponytail", "level": "lite" }
                ],
                "expected_revision": 0
            }),
            json!({ "styles": [], "expected_revision": i64::MAX }),
            json!({
                "styles": [
                    { "id": "terse-prose", "level": "full" },
                    { "id": "less-code", "level": "full" },
                    { "id": "ponytail", "level": "full" },
                    { "id": "ponytail", "level": "ultra" }
                ],
                "expected_revision": 0
            }),
        ] {
            assert!(
                serde_json::from_value::<OutputStylesInput>(payload)
                    .expect("known payload shape")
                    .into_styles()
                    .is_err()
            );
        }
    }

    #[tokio::test]
    async fn output_styles_settings_commit_apply_immediately_and_reject_stale_revision() {
        let database = TestDatabase::open().await;
        let state = AppState::new(database.config(), database.db.clone());
        let input = OutputStylesInput {
            styles: vec![OutputStyleInputEntry {
                id: "less-code".to_owned(),
                level: "full".to_owned(),
            }],
            expected_revision: 0,
        };
        let Json(saved) = update_output_styles(
            State(crate::state::SettingsService::from_app_state(&state)),
            Json(input),
        )
        .await
        .expect("save output styles");
        assert_eq!(saved["revision"], 1);
        assert_eq!(saved["source"], "database");
        assert_eq!(state.output_styles().revision, 1);
        assert_eq!(
            crate::infra::db::load_output_styles(state.db())
                .await
                .expect("read committed styles"),
            state.output_styles()
        );

        let stale = OutputStylesInput {
            styles: Vec::new(),
            expected_revision: 0,
        };
        let (status, _) = update_output_styles(
            State(crate::state::SettingsService::from_app_state(&state)),
            Json(stale),
        )
        .await
        .expect_err("stale revision conflicts");
        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(state.output_styles().revision, 1);
    }

    #[tokio::test]
    async fn output_styles_commit_and_publish_survive_caller_cancellation() {
        let database = TestDatabase::open().await;
        let state = AppState::new(database.config(), database.db.clone());
        let database_for_blocker = state.db().clone();
        let (writer_started_sender, mut writer_started_receiver) =
            tokio::sync::watch::channel(false);
        let writer_barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let barrier_for_writer = writer_barrier.clone();
        let blocker = tokio::spawn(async move {
            database_for_blocker
                .write(move |_| {
                    let _ = writer_started_sender.send(true);
                    barrier_for_writer.wait();
                    barrier_for_writer.wait();
                    Ok(())
                })
                .await
        });
        // Hold the LMDB writer transaction while the output-style worker
        // queues its commit, then cancel only the HTTP-side waiter.
        writer_started_receiver
            .changed()
            .await
            .expect("writer blocker transaction starts");
        writer_barrier.wait();
        let request_state = state.clone();
        let request = tokio::spawn(async move {
            crate::state::SettingsService::from_app_state(&request_state)
                .save_output_styles(
                    vec![OutputStyleSelection {
                        id: output_style_support::OutputStyleId::Ponytail,
                        level: OutputStyleLevel::Ultra,
                    }],
                    0,
                    true,
                )
                .await
        });
        tokio::time::timeout(std::time::Duration::from_secs(2), async {
            loop {
                if state
                    .runtime()
                    .output_styles_update_lock
                    .try_lock()
                    .is_err()
                {
                    break;
                }
                tokio::task::yield_now().await;
            }
        })
        .await
        .expect("detached update worker acquires its serialization lock");
        request.abort();
        assert!(request.await.is_err());
        writer_barrier.wait();
        blocker
            .await
            .expect("writer blocker task")
            .expect("writer blocker commits");

        tokio::time::timeout(std::time::Duration::from_secs(3), async {
            loop {
                let persisted = crate::infra::db::load_output_styles(state.db())
                    .await
                    .expect("read output styles after cancelled request");
                if persisted.revision == 1 && state.output_styles() == persisted {
                    break persisted;
                }
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("detached update commits and publishes after caller cancellation");
    }
}
