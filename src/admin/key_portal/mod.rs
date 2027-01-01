//! Self-service API-key portal: isolated read-only session and statistics.
//!
//! A key holder proves possession of the raw `exo_...` key once, then receives
//! a signed opaque cookie bound to that key id. No raw key is stored in the
//! cookie or returned in any response. Every request re-reads the key row, so
//! a disabled or removed key loses access immediately. Routes live outside the
//! admin middleware and never share the admin cookie name.
//!
//! Implementation split: `session` owns signing/cookie/session-payload logic,
//! `handlers` owns the HTTP endpoints, `export` owns usage export rows.
#[cfg(test)]
use serde_json::json;

use super::*;

#[cfg(test)]
use axum::body::Body;
#[cfg(test)]
use axum::http::StatusCode;
use axum::{
    Router,
    routing::{get, post},
};
mod export;
mod handlers;
mod session;

pub(crate) use crate::infra::db::api_keys::{
    api_key_is_expired, api_key_spent_cost, api_key_spent_cost_cached, parse_rfc3339_epoch,
};
pub(crate) use export::{export_rows, usage_csv};

pub(crate) fn router(state: &AppState) -> Router<AppState> {
    Router::new()
        .route(
            "/api/v1/key-portal/login",
            post(handlers::login)
                .route_layer(axum::middleware::from_fn_with_state(
                    state.clone(),
                    crate::admin::gates::require_login_origin,
                ))
                .route_layer(axum::middleware::from_fn_with_state(
                    state.clone(),
                    crate::admin::gates::record_auth_refusal,
                )),
        )
        .route("/api/v1/key-portal/logout", post(handlers::logout))
        .route("/api/v1/key-portal/session", get(handlers::session))
        .route("/api/v1/key-portal/stats", get(handlers::stats))
        .route("/api/v1/key-portal/export", get(handlers::export))
}

#[cfg(test)]
#[path = "tests.rs"]
mod tests;
