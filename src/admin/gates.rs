//! Admin authentication middleware.
//!
//! Owns login rate limiting, session validation, and per-request API quota
//! so route handlers never repeat the auth preamble.

use super::errors::admin_rate_limited_response;
use crate::state::AdminRuntime;
use axum::{
    Json,
    extract::State,
    http::{Request, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};
use serde_json::json;

/// Index of the credential flow a request path belongs to, if any.
fn auth_flow_index(path: &str) -> Option<usize> {
    match path {
        "/api/v1/admin/auth/login" => Some(0),
        "/api/v1/admin/auth/reauth" => Some(1),
        "/api/v1/admin/settings/admin-password" => Some(2),
        "/api/v1/key-portal/login" => Some(3),
        _ => None,
    }
}

/// Counts and logs refused credential requests: 401, 429, 403 and 415 on the
/// four credential endpoints. Logs carry the flow, the refusal kind and the
/// client address, never the submitted password or key.
pub(crate) async fn record_auth_refusal(
    State(state): State<AdminRuntime>,
    request: Request<axum::body::Body>,
    next: Next,
) -> Response {
    let Some(flow) = auth_flow_index(request.uri().path()) else {
        return next.run(request).await;
    };
    let client =
        crate::security::client_ip::client_address(&request, state.config.trust_proxy_headers);
    let response = next.run(request).await;
    let reason = match response.status() {
        StatusCode::UNAUTHORIZED => 0,
        StatusCode::TOO_MANY_REQUESTS => 1,
        StatusCode::FORBIDDEN => 2,
        StatusCode::UNSUPPORTED_MEDIA_TYPE => 3,
        _ => return response,
    };
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs());
    if reason == 0 {
        state.auth_refusals.note_global_failure(now);
    }
    if state.auth_refusals.record(flow, reason, now) {
        tracing::warn!(
            flow = crate::state::AUTH_FLOWS[flow],
            reason = crate::state::AUTH_REFUSAL_REASONS[reason],
            client = %client,
            "admin credential request refused (further refusals are counted, not logged, for a few seconds)"
        );
    }
    response
}

/// Refuses a login request that a browser on another site could have sent.
/// It runs before the login limiter, so a forged request consumes no attempt.
/// A request with neither `Origin` nor `Sec-Fetch-Site` comes from a
/// non-browser client, which a cross-site page cannot forge: browsers always
/// attach `Origin` to a cross-site POST. Every login still needs a JSON body,
/// which a cross-site simple request cannot send.
pub(crate) async fn require_login_origin(
    State(state): State<AdminRuntime>,
    request: Request<axum::body::Body>,
    next: Next,
) -> Response {
    let browser_initiated = request.headers().contains_key(axum::http::header::ORIGIN)
        || request.headers().contains_key("sec-fetch-site");
    if browser_initiated
        && let Some(reason) = super::cookie_policy::same_origin_rejection(&state, &request)
    {
        let message = if reason == "origin-scheme-mismatch" {
            "the page is served over HTTPS but ExoRoute received plain HTTP: put ExoRoute behind a TLS reverse proxy that sends X-Forwarded-Proto: https, and set EXOROUTE_TRUST_PROXY_HEADERS=true"
        } else {
            "cross-origin login refused"
        };
        return super::errors::fail(StatusCode::FORBIDDEN, message).into_response();
    }
    if !is_json_request(&request) {
        return super::errors::fail(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "login requires an application/json body",
        )
        .into_response();
    }
    next.run(request).await
}

fn is_json_request(request: &Request<axum::body::Body>) -> bool {
    request
        .headers()
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|mime| mime.trim().eq_ignore_ascii_case("application/json"))
}

pub(crate) async fn rate_limit_admin_login(
    State(state): State<AdminRuntime>,
    request: Request<axum::body::Body>,
    next: Next,
) -> Response {
    let peer_ip = crate::security::client_ip::client_ip(&request, state.config.trust_proxy_headers);
    let decision = state.admin_login_limiter.check(&peer_ip);
    if !decision.allowed {
        return admin_rate_limited_response("admin login rate limit exceeded", decision);
    }
    next.run(request).await
}

pub(crate) async fn require_admin(
    State(state): State<AdminRuntime>,
    State(runtime): State<crate::state::RuntimeState>,
    mut request: Request<axum::body::Body>,
    next: Next,
) -> Response {
    let peer_ip = crate::security::client_ip::client_ip(&request, state.config.trust_proxy_headers);

    let presented = request
        .headers()
        .get("authorization")
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.strip_prefix("Bearer "))
        .or_else(|| {
            request
                .headers()
                .get("x-admin-key")
                .and_then(|h| h.to_str().ok())
        })
        .map(str::to_owned);
    let session = match presented.as_deref() {
        Some(token) => state.admin_session(token).await,
        None => None,
    };
    let Some(session) = session else {
        // Older unit tests exercise handler behavior without configuring admin auth.
        // Production requests always require a login-issued in-memory session.
        #[cfg(test)]
        if state.admin_key_handle.read().await.is_none() {
            let has_stored_auth = crate::infra::db::has_admin_auth(&state.db)
                .await
                .unwrap_or(true);
            if !has_stored_auth {
                return next.run(request).await;
            }
        }
        let decision = state.admin_auth_failure_limiter.check(&peer_ip);
        if !decision.allowed {
            return admin_rate_limited_response(
                "admin authentication failure rate limit exceeded",
                decision,
            );
        }
        return unauthorized_response();
    };
    // Access tokens are cached for ten minutes, but persisted family expiry and
    // revocation must take effect on the next admin request.
    match super::sessions::family_is_active(&state, &session.family_id).await {
        Ok(true) => {}
        Ok(false) => {
            state.revoke_admin_family(&session.family_id).await;
            return unauthorized_response();
        }
        Err(error) => {
            let (status, body) = super::sessions::session_database_error(error);
            return (status, body).into_response();
        }
    }
    request
        .extensions_mut()
        .insert(crate::state::AdminRequestContext {
            family_id: session.family_id.clone(),
        });
    // Key the quota by session family, not by access token: a browser tab
    // rotates its access token every refresh (~10 min), and keying by the
    // token would hand it a fresh quota on every rotation. `family_id` is
    // the stable per-login identity minted in sessions/lifecycle.rs, and it
    // already scopes step-up proofs. A plain `admin:<family>` key needs no
    // hashing: family ids are random UUIDs, and the limiter only compares
    // them for equality.
    let session_identity = format!("admin:{}", session.family_id);
    let decision = {
        let runtime = runtime
            .operational_settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        state.admin_api_limiter.check_with_policy(
            &session_identity,
            crate::security::rate_limit::RateLimitPolicy::FixedWindow {
                max_requests: runtime.settings.admin_api_max_requests,
                window: runtime.settings.admin_api_window,
            },
        )
    };
    if !decision.allowed {
        return admin_rate_limited_response("admin API rate limit exceeded", decision);
    }
    if session.must_change_password
        && !(request.method() == axum::http::Method::PUT
            && request.uri().path() == "/api/v1/admin/settings/admin-password")
    {
        return (StatusCode::FORBIDDEN, Json(json!({"error":{"code":"admin_password_change_required","message":"change the admin password before using the dashboard","must_change_password":true}}))).into_response();
    }
    next.run(request).await
}

fn unauthorized_response() -> Response {
    (StatusCode::UNAUTHORIZED, Json(json!({"error":{"code":"admin_session_expired","message":"admin authentication required","type":"authentication_error"}}))).into_response()
}
