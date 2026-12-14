//! Self-service API-key portal: isolated read-only session and statistics.
//!
//! A key holder proves possession of the raw `exo_...` key once, then receives
//! a signed opaque cookie bound to that key id. No raw key is stored in the
//! cookie or returned in any response. Every request re-reads the key row, so
//! a disabled or removed key loses access immediately. Routes live outside the
//! admin middleware and never share the admin cookie name.

use super::api_keys::{ExportQuery, build_usage_export};
use super::cookie_policy::cookie_is_secure;
use super::errors::admin_rate_limited_response;
use super::*;
use crate::infra::db::stores::{ApiKeyStore, ProviderModelStore, ProviderReadStore};
use crate::infra::storage::Record;
use crate::infra::storage::StorageError;
use crate::infra::telemetry::api_key_statistics_snapshot;
use crate::security::api_key_scope::ApiKeyScope;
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

use super::export::recent_requests;
use super::session::*;
pub(crate) async fn login(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    mut request: Request<Body>,
) -> Response {
    let input: LoginRequest = match super::auth::parse_auth_json(&mut request).await {
        Ok(input) => input,
        Err(error) => return error.into_response(),
    };
    let peer_ip = crate::security::client_ip::client_ip(&request, state.config.trust_proxy_headers);
    let decision = state.key_portal_login_limiter.check(&peer_ip);
    if !decision.allowed {
        return admin_rate_limited_response("key portal login rate limit exceeded", decision)
            .into_response();
    }
    let Some(token) = input
        .api_key
        .filter(|token| !token.is_empty() && token.len() <= 4096 && token.starts_with("exo_"))
    else {
        return unauthorized().into_response();
    };
    let candidate = crate::security::token_hash(&token);
    let lookup_hash = candidate.clone();
    let index = format!("token/{}", hex(&candidate));
    let key_id = match state
        .db
        .read(move |transaction| {
            let Some(key_id) = transaction.api_key_token_owner(&index)? else {
                let _ = crate::security::secure_eq(&lookup_hash, &[0_u8; 32]);
                return Ok(None);
            };
            let Some(record) = transaction.api_key_record(&key_id)? else {
                let _ = crate::security::secure_eq(&lookup_hash, &[0_u8; 32]);
                return Ok(None);
            };
            if !record.boolean("enabled")?
                || !crate::security::secure_eq(record.bytes("token_hash")?, &lookup_hash)
            {
                return Ok(None);
            }
            Ok(Some(key_id))
        })
        .await
    {
        Ok(Some(key_id)) => key_id,
        Ok(None) => return unauthorized().into_response(),
        Err(error) => return internal(error).into_response(),
    };
    let record = match key_record(&state, &key_id).await {
        Ok(Some(record)) => record,
        Ok(None) => return unauthorized().into_response(),
        Err(error) => return internal(error).into_response(),
    };
    let spent = api_key_spent_cost(&state.db, &telemetry, &key_id).await;
    let key = match key_json(&record, spent) {
        Ok(key) => key,
        Err(error) => return internal(error).into_response(),
    };
    let version = match token_version(&record) {
        Ok(version) => version,
        Err(error) => return internal(error).into_response(),
    };
    let secret = match signing_secret(&state).await {
        Ok(secret) => secret,
        Err(()) => return missing_secret().into_response(),
    };
    let signed = match encode_session(
        &SessionPayload {
            v: 1,
            k: key_id,
            e: unix_seconds().saturating_add(SESSION_TTL_SECONDS),
            n: uuid::Uuid::new_v4().simple().to_string(),
            t: version,
        },
        &secret,
    ) {
        Ok(signed) => signed,
        Err(error) => return internal(error).into_response(),
    };
    let mut response = (
        StatusCode::OK,
        Json(json!({"authenticated": true, "key": key})),
    )
        .into_response();
    set_cookie(&mut response, &signed, cookie_is_secure(&state, &request));
    no_store(&mut response);
    response
}

pub(crate) async fn logout(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    request: Request<Body>,
) -> Response {
    // Same same-origin bar as admin logout: a cross-site POST must not be
    // able to revoke (or probe) a portal session.
    if let Some(reason) = super::cookie_policy::same_origin_rejection(&state, &request) {
        tracing::debug!(
            reason,
            "rejected a key-portal logout that was not same-origin"
        );
        return fail(
            StatusCode::FORBIDDEN,
            "same-origin browser request required",
        )
        .into_response();
    }
    if let Some(payload) = session_payload(&state, request.headers()).await
        && let Err(error) =
            super::session::revoke_key_portal_session_persisted(&state, &payload.n, payload.e).await
    {
        tracing::warn!(%error, "could not persist key-portal session revocation");
    }
    let mut response = (StatusCode::OK, Json(json!({"authenticated": false}))).into_response();
    clear_cookie(&mut response, cookie_is_secure(&state, &request));
    no_store(&mut response);
    response
}

pub(crate) async fn session(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    request: Request<Body>,
) -> Response {
    let payload = match session_payload(&state, request.headers()).await {
        Some(payload) => payload,
        None => return unauthorized().into_response(),
    };
    let record = match key_record(&state, &payload.k).await {
        Ok(Some(record)) => record,
        Ok(None) => return unauthorized().into_response(),
        Err(error) => return internal(error).into_response(),
    };
    let version = match token_version(&record) {
        Ok(version) => version,
        Err(error) => return internal(error).into_response(),
    };
    if !crate::security::secure_eq(payload.t.as_bytes(), version.as_bytes()) {
        return unauthorized().into_response();
    }
    let spent = api_key_spent_cost(&state.db, &telemetry, &payload.k).await;
    let key = match key_json(&record, spent) {
        Ok(key) => key,
        Err(error) => return internal(error).into_response(),
    };
    let mut response = (
        StatusCode::OK,
        Json(json!({"authenticated": true, "key": key})),
    )
        .into_response();
    no_store(&mut response);
    response
}

pub(crate) async fn stats(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    Query(query): Query<StatsQuery>,
    request: Request<Body>,
) -> Response {
    let payload = match session_payload(&state, request.headers()).await {
        Some(payload) => payload,
        None => return unauthorized().into_response(),
    };
    let record = match key_record(&state, &payload.k).await {
        Ok(Some(record)) => record,
        Ok(None) => return unauthorized().into_response(),
        Err(error) => return internal(error).into_response(),
    };
    let version = match token_version(&record) {
        Ok(version) => version,
        Err(error) => return internal(error).into_response(),
    };
    if !crate::security::secure_eq(payload.t.as_bytes(), version.as_bytes()) {
        return unauthorized().into_response();
    }
    let spent = api_key_spent_cost(&state.db, &telemetry, &payload.k).await;
    let key = match key_json(&record, spent) {
        Ok(key) => key,
        Err(error) => return internal(error).into_response(),
    };
    let (range, minutes) = range_window(query.range);
    let snapshot = match crate::infra::telemetry::api_key_statistics_snapshot(
        &state.db, &payload.k, range, minutes, &telemetry,
    )
    .await
    {
        Ok(snapshot) => snapshot,
        Err(error) => return internal(error).into_response(),
    };
    let number = |field: &str| -> i64 { snapshot.get(field).and_then(Value::as_i64).unwrap_or(0) };
    let input_tokens = number("input_tokens");
    let output_tokens = number("output_tokens");
    let cached_tokens = number("cached_tokens");
    let models = snapshot
        .get("model_breakdown")
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter()
                .map(|row| {
                    let average_latency_ms = row
                        .get("average_latency_ms")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0);
                    json!({
                        "model": row.get("model").and_then(Value::as_str).unwrap_or(""),
                        "provider": row.get("provider").and_then(Value::as_str).unwrap_or(""),
                        "requests": row.get("requests").and_then(Value::as_i64).unwrap_or(0),
                        "failed": row.get("failures").and_then(Value::as_i64).unwrap_or(0),
                        "total_tokens": row.get("input_tokens").and_then(Value::as_i64).unwrap_or(0)
                            + row.get("output_tokens").and_then(Value::as_i64).unwrap_or(0)
                            + row.get("cached_tokens").and_then(Value::as_i64).unwrap_or(0),
                        "cost_micro_usd": row.get("cost_micro_usd").and_then(Value::as_i64).unwrap_or(0),
                        "avg_latency_ms": average_latency_ms,
                    })
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let recent = match recent_requests(&state, &payload.k).await {
        Ok(recent) => recent,
        Err(error) => return internal(error).into_response(),
    };
    let mut response = (
        StatusCode::OK,
        Json(json!({
            "key": key,
            "summary": {
                "total_requests": number("total_requests"),
                "success_requests": number("successes"),
                "failed_requests": number("failures"),
                "success_rate": snapshot.get("success_rate").and_then(Value::as_f64).unwrap_or(0.0),
                "input_tokens": input_tokens,
                "output_tokens": output_tokens,
                "cached_tokens": cached_tokens,
                "total_tokens": input_tokens.saturating_add(output_tokens).saturating_add(cached_tokens),
                "total_cost_micro_usd": snapshot
                    .get("cost")
                    .and_then(|cost| cost.get("cost_micro_usd"))
                    .and_then(Value::as_i64)
                    .unwrap_or(0),
                "avg_latency_ms": snapshot.get("average_latency_ms").and_then(Value::as_f64).unwrap_or(0.0),
            },
            "models": models,
            "recent_requests": recent,
        })),
    )
        .into_response();
    no_store(&mut response);
    response
}

pub(crate) async fn export(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    Query(query): Query<ExportQuery>,
    request: Request<Body>,
) -> Response {
    let payload = match session_payload(&state, request.headers()).await {
        Some(payload) => payload,
        None => return unauthorized().into_response(),
    };
    // Same live-key proof as session/stats: a disabled, removed, expired, or
    // rotated key loses portal access immediately, including export. The
    // shared builder used by the admin export intentionally does not apply
    // this check (admin export of a disabled key is legitimate), so the
    // check lives only in this portal handler.
    let record = match key_record(&state, &payload.k).await {
        Ok(Some(record)) => record,
        Ok(None) => return unauthorized().into_response(),
        Err(error) => return internal(error).into_response(),
    };
    let version = match token_version(&record) {
        Ok(version) => version,
        Err(error) => return internal(error).into_response(),
    };
    if !crate::security::secure_eq(payload.t.as_bytes(), version.as_bytes()) {
        return unauthorized().into_response();
    }
    // Any client-supplied `id` is ignored; only the signed session key is used.
    match build_usage_export(&state, &telemetry, &payload.k, &query).await {
        Ok(response) => response,
        Err((status, body)) => (status, body).into_response(),
    }
}
