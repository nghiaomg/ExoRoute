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

use super::cookie_policy::cookie_is_secure;
use super::errors::admin_rate_limited_response;
use super::*;
use crate::infra::db::stores::{ProviderModelStore, ProviderReadStore};
use crate::infra::storage::Record;
use crate::infra::storage::StorageError;

use crate::security::token_hash;
use axum::{
    Router,
    body::Body,
    extract::{Query, Request, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::time::{SystemTime, UNIX_EPOCH};
use subtle::ConstantTimeEq;

mod export;
mod handlers;
mod session;

pub(crate) use super::api_keys::build_usage_export;
pub(crate) use crate::infra::db::api_keys::{
    api_key_is_expired, api_key_spent_cost, api_key_spent_cost_cached, api_key_spent_cost_micros,
    parse_rfc3339_epoch, recent_requests_total,
};
pub(crate) use export::{export_rows, recent_requests, usage_csv};

pub(crate) fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/key-portal/login", post(handlers::login))
        .route("/api/v1/key-portal/logout", post(handlers::logout))
        .route("/api/v1/key-portal/session", get(handlers::session))
        .route("/api/v1/key-portal/stats", get(handlers::stats))
        .route("/api/v1/key-portal/export", get(handlers::export))
}

#[cfg(test)]
#[path = "key_portal/tests.rs"]
mod tests;
