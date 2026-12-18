use super::*;

fn provider_auth_callback_routes() -> Router<AppState> {
    Router::new()
        .route(
            "/api/v1/admin/providers/auth/callback",
            post(complete_provider_auth_callback),
        )
        .route(
            "/api/v1/admin/providers/{id}/auth/{flow_id}/complete",
            post(complete_provider_auth_callback_for_flow),
        )
        .layer(DefaultBodyLimit::max(MAX_PROVIDER_AUTH_CALLBACK_BODY_BYTES))
}

fn provider_routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/admin/overview", get(overview))
        .route("/api/v1/admin/overview/dashboard", get(dashboard))
        .route(
            "/api/v1/admin/overview/upstream-events",
            get(providers::upstream_events),
        )
        .route("/api/v1/admin/metrics", get(prometheus_metrics))
        .route("/api/v1/admin/provider-presets", get(list_provider_presets))
        .route(
            "/api/v1/admin/provider-presets/reload",
            post(reload_provider_presets),
        )
        .route(
            "/api/v1/admin/providers",
            get(providers::list_providers).post(providers::create_provider),
        )
        .route(
            "/api/v1/admin/providers/{id}/keys",
            get(providers::list_provider_keys).post(providers::create_provider_key),
        )
        .route(
            "/api/v1/admin/providers/{id}/keys/{key_id}",
            put(providers::update_provider_key).delete(providers::delete_provider_key),
        )
        .route(
            "/api/v1/admin/providers/{id}/keys/{key_id}/order",
            put(providers::swap_provider_key_order),
        )
        .route(
            "/api/v1/admin/providers/{id}/keys/{key_id}/usage",
            get(providers::provider_key_usage).post(providers::refresh_provider_key_usage),
        )
        .route(
            "/api/v1/admin/providers/{id}/keys/{key_id}/usage-budget",
            put(providers::update_provider_usage_budget),
        )
        .route(
            "/api/v1/admin/providers/{id}/usage",
            get(providers::provider_usage).post(providers::refresh_provider_usage),
        )
        .route(
            "/api/v1/admin/providers/{id}/thinking-settings",
            put(providers::update_provider_thinking_settings),
        )
        .route(
            "/api/v1/admin/providers/{id}/key-strategy",
            put(providers::update_provider_key_strategy),
        )
        .route(
            "/api/v1/admin/providers/{id}",
            put(providers::update_provider).delete(providers::delete_provider),
        )
        .route(
            "/api/v1/admin/providers/{id}/models",
            get(providers::list_provider_models).delete(providers::delete_provider_model),
        )
        .route(
            "/api/v1/admin/providers/{id}/models/search",
            get(providers::search_provider_models),
        )
        .route(
            "/api/v1/admin/providers/{id}/models/routing",
            get(providers::list_provider_model_routing)
                .put(providers::update_provider_model_routing),
        )
        .route(
            "/api/v1/admin/providers/{id}/models/provider-routing",
            put(providers::update_provider_model_provider_routing),
        )
        .route(
            "/api/v1/admin/providers/{id}/models/import",
            post(providers::import_provider_models),
        )
        .route(
            "/api/v1/admin/providers/{id}/models/manual",
            post(providers::add_manual_provider_model),
        )
        .route(
            "/api/v1/admin/providers/{id}/quota",
            get(providers::provider_quota).put(providers::update_provider_quota_target),
        )
        .route(
            "/api/v1/admin/providers/{id}/auth/start",
            post(start_provider_auth),
        )
        .route(
            "/api/v1/admin/providers/{id}/auth/{flow_id}",
            get(provider_auth_status),
        )
        .route(
            "/api/v1/admin/providers/{id}/auth/{flow_id}/poll",
            post(provider_auth::provider_auth_poll),
        )
        .merge(provider_auth_callback_routes())
        .route(
            "/api/v1/admin/providers/{id}/api-key-auth/start",
            post(provider_api_key_auth::start),
        )
        .route(
            "/api/v1/admin/providers/{id}/api-key-auth/{flow_id}",
            get(provider_api_key_auth::status),
        )
        .route(
            "/api/v1/admin/providers/{id}/api-key-auth/{flow_id}/apply",
            post(provider_api_key_auth::apply),
        )
        .route(
            "/api/v1/admin/providers/{id}/antigravity-cli/import",
            post(import_antigravity_cli_login),
        )
        .route(
            "/api/v1/admin/providers/{id}/kiro/import",
            post(import_kiro_login),
        )
        // Kept as aliases so existing dashboard builds and API clients keep working.
        .route(
            "/api/v1/admin/providers/{id}/codex/oauth/start",
            post(start_provider_auth),
        )
        .route(
            "/api/v1/admin/providers/{id}/codex/oauth/{flow_id}",
            get(provider_auth_status),
        )
}

fn combo_routes() -> Router<AppState> {
    Router::new()
        .route(
            "/api/v1/admin/combos",
            get(combos::list_combos).post(combos::create_combo),
        )
        .route(
            "/api/v1/admin/combos/provider-options",
            get(combos::list_provider_options),
        )
        .route("/api/v1/admin/combos/import", post(combos::import_combos))
        .route(
            "/api/v1/admin/combos/{id}",
            put(combos::update_combo)
                .patch(combos::update_combo_enabled)
                .delete(combos::delete_combo),
        )
        // Retain the legacy management endpoints for existing dashboard builds.
        .route(
            "/api/v1/admin/routes",
            get(combos::list_routes).post(combos::create_route),
        )
        .route(
            "/api/v1/admin/routes/{id}",
            put(combos::update_route).delete(combos::delete_route),
        )
        .route("/api/v1/admin/models", get(combos::list_models))
        .route("/api/v1/admin/models/test", post(model_probes::test_models))
}

fn proxy_routes() -> Router<AppState> {
    Router::new()
        .route(
            "/api/v1/admin/proxies",
            get(proxies::list_proxies).post(proxies::create_proxy),
        )
        .route(
            "/api/v1/admin/proxies/options",
            get(proxies::list_proxy_options),
        )
        .route(
            "/api/v1/admin/proxies/stats",
            get(proxies::proxy_traffic_stats),
        )
        .route(
            "/api/v1/admin/proxies/bulk",
            post(proxies::bulk_create_proxies),
        )
        .route(
            "/api/v1/admin/proxies/{id}",
            put(proxies::update_proxy).delete(proxies::delete_proxy),
        )
        .route(
            "/api/v1/admin/proxies/{id}/check",
            post(proxies::check_proxy),
        )
}

fn workspace_routes() -> Router<AppState> {
    // The enlarged body limit applies to the chat POSTs only (inlined base64
    // attachments); every other admin route keeps the axum default limit.
    Router::new()
        .route(
            "/api/v1/admin/workspace/chat",
            post(workspace::send_workspace_chat),
        )
        .route(
            "/api/v1/admin/workspace/chat/stream",
            post(workspace::stream_workspace_chat),
        )
        .route(
            "/api/v1/admin/workspace/chat/models",
            get(workspace::workspace_chat_models),
        )
        .layer(DefaultBodyLimit::max(
            workspace::MAX_WORKSPACE_CHAT_BODY_BYTES,
        ))
}

fn operations_routes(state: &AppState) -> Router<AppState> {
    Router::new()
        .route("/api/v1/admin/requests", get(request_logs::list_requests))
        .route(
            "/api/v1/admin/requests/events",
            get(request_logs::request_events),
        )
        .route("/api/v1/admin/statistics", get(statistics::get_statistics))
        .route(
            "/api/v1/admin/api-keys/{id}/statistics",
            get(statistics::get_api_key_statistics),
        )
        .route(
            "/api/v1/admin/api-keys/statistics",
            get(statistics::get_api_key_summaries),
        )
        .route(
            "/api/v1/admin/request-logs",
            delete(request_logs::delete_request_logs),
        )
        .route("/api/v1/admin/settings", get(settings::settings))
        .route(
            "/api/v1/admin/settings/update-check",
            get(update_check::check_for_updates),
        )
        .route(
            "/api/v1/admin/settings/resource-limits",
            get(settings::get_gateway_resource_limits)
                .put(settings::update_gateway_resource_limits),
        )
        .route(
            "/api/v1/admin/settings/operational",
            get(settings::get_operational_settings).put(settings::update_operational_settings),
        )
        .route(
            "/api/v1/admin/settings/operational/reset",
            post(settings::reset_operational_settings),
        )
        .route(
            "/api/v1/admin/settings/output-styles",
            get(settings::get_output_styles).put(settings::update_output_styles),
        )
        .route(
            "/api/v1/admin/settings/output-styles/reset",
            post(settings::reset_output_styles),
        )
        .route(
            "/api/v1/admin/database/export",
            get(database::export_database),
        )
        .route(
            "/api/v1/admin/database/import",
            post(database::import_database),
        )
        .route(
            "/api/v1/admin/auth/reauth",
            post(sessions::reauthenticate).route_layer(middleware::from_fn_with_state(
                state.clone(),
                rate_limit_admin_login,
            )),
        )
        .route(
            "/api/v1/admin/settings/admin-password",
            put(auth::change_admin_password),
        )
        .route(
            "/api/v1/admin/api-keys",
            get(api_keys::list_api_keys).post(api_keys::create_api_key),
        )
        .route(
            "/api/v1/admin/api-keys/{id}",
            delete(api_keys::delete_api_key).put(api_keys::update_api_key),
        )
        .route(
            "/api/v1/admin/api-keys/{id}/models",
            get(api_keys::list_api_key_models),
        )
        .route(
            "/api/v1/admin/api-keys/{id}/export",
            get(api_keys::export_api_key_usage),
        )
        .route(
            "/api/v1/admin/api-keys/{id}/rotate",
            post(api_keys::rotate_api_key),
        )
}

pub(crate) fn router(state: AppState) -> Router<AppState> {
    let protected = Router::new()
        .merge(provider_routes())
        .merge(combo_routes())
        .merge(proxy_routes())
        .merge(workspace_routes())
        .merge(operations_routes(&state))
        .route_layer(middleware::from_fn_with_state(state.clone(), require_admin));

    Router::new()
        .route(
            "/api/v1/admin/auth/login",
            post(auth::admin_login).route_layer(middleware::from_fn_with_state(
                state.clone(),
                rate_limit_admin_login,
            )),
        )
        .route("/api/v1/admin/auth/refresh", post(sessions::refresh))
        .route("/api/v1/admin/auth/logout", post(sessions::logout))
        .merge(protected)
}
