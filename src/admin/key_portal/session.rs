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
use crate::infra::db::stores::{ProviderModelStore, ProviderReadStore};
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
pub(super) const COOKIE_NAME: &str = "exoroute_key_session";
pub(super) const COOKIE_PATH: &str = "/api/v1/key-portal";
pub(super) const SESSION_TTL_SECONDS: u64 = 24 * 60 * 60;
pub(super) const MAX_TOKEN_BYTES: usize = 2048;
pub(super) const SESSION_DOMAIN: &[u8] = b"exoroute-key-portal-v1";

#[derive(Debug, Deserialize)]
pub(super) struct LoginRequest {
    pub(super) api_key: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, Deserialize)]
pub(crate) enum StatsRange {
    #[serde(rename = "24h")]
    TwentyFourHours,
    #[serde(rename = "7d")]
    #[default]
    SevenDays,
    #[serde(rename = "30d")]
    ThirtyDays,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct StatsQuery {
    #[serde(default)]
    pub(super) range: StatsRange,
}

pub(super) fn range_window(range: StatsRange) -> (&'static str, i64) {
    match range {
        StatsRange::TwentyFourHours => ("1d", 24 * 60),
        StatsRange::SevenDays => ("7d", 7 * 24 * 60),
        StatsRange::ThirtyDays => ("30d", 30 * 24 * 60),
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct SessionPayload {
    pub(super) v: u8,
    pub(super) k: String,
    pub(super) e: u64,
    pub(super) n: String,
    /// Short digest of the key's `token_hash`, so a recreated key id cannot
    /// reuse an older session.
    pub(super) t: String,
}

pub(super) fn unix_seconds() -> u64 {
    crate::state::clock::unix_seconds().max(0) as u64
}

pub(super) fn hex(bytes: &[u8]) -> String {
    let mut encoded = String::with_capacity(bytes.len().saturating_mul(2));
    for byte in bytes {
        use std::fmt::Write as _;
        let _ = write!(encoded, "{byte:02x}");
    }
    encoded
}

/// Derives the portal signing secret. The production bootstrap always
/// establishes a master key before the portal is reachable, so the
/// admin-key fallback below only serves configurations that deliberately
/// run without one; it warns loudly instead of reading as the normal path.
/// With neither configured the portal fails closed.
pub(super) fn revoke_key_portal_session_in_memory(
    admin: &crate::state::AdminRuntime,
    nonce: &str,
    expiry: u64,
) {
    const MAX_REVOKED_SESSIONS: usize = 4096;
    let now = crate::state::clock::unix_seconds().max(0) as u64;
    let mut revoked = admin
        .key_portal_revoked
        .write()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    revoked.retain(|_, expires| *expires > now);
    if revoked.contains_key(nonce) {
        return;
    }
    if revoked.len() >= MAX_REVOKED_SESSIONS
        && let Some(oldest) = revoked
            .iter()
            .min_by_key(|(_, expires)| **expires)
            .map(|(nonce, _)| nonce.clone())
    {
        revoked.remove(&oldest);
    }
    revoked.insert(nonce.to_owned(), expiry);
}

pub(super) async fn revoke_key_portal_session_persisted(
    admin: &crate::state::AdminRuntime,
    nonce: &str,
    expiry: u64,
) -> Result<(), crate::infra::storage::StorageError> {
    revoke_key_portal_session_in_memory(admin, nonce, expiry);
    let key = nonce.to_owned();
    admin
        .db
        .write(move |transaction| {
            transaction.put(
                crate::infra::storage::Table::KeyPortalRevokedSessions,
                &key,
                &crate::infra::storage::Record::new().with(
                    "expires_at",
                    crate::infra::storage::Field::I64(i64::try_from(expiry).unwrap_or(i64::MAX)),
                ),
            )
        })
        .await
}

pub(super) async fn signing_secret(state: &crate::state::AdminRuntime) -> Result<[u8; 32], ()> {
    if let Some(master_key) = state.config.master_key {
        return Ok(master_key);
    }
    tracing::warn!(
        "key portal is signing sessions with the admin-key fallback because no master key is configured"
    );
    let admin_key = state.admin_key_handle.read().await;
    let Some(material) = admin_key.as_deref() else {
        return Err(());
    };
    let mut hasher = Sha256::new();
    hasher.update(SESSION_DOMAIN);
    hasher.update(material.as_bytes());
    Ok(hasher.finalize().into())
}

pub(super) fn mac(secret: &[u8; 32], payload: &str) -> [u8; 32] {
    // HMAC-SHA256 (RFC 2104) over the domain-separated payload. The former
    // prefix construction SHA256(domain || secret || payload) is not used:
    // HMAC is the standard MAC and carries no length-extension exposure.
    const BLOCK_SIZE: usize = 64;
    let mut key_block = [0_u8; BLOCK_SIZE];
    key_block[..secret.len()].copy_from_slice(secret);
    let mut inner_pad = [0_u8; BLOCK_SIZE];
    let mut outer_pad = [0_u8; BLOCK_SIZE];
    for index in 0..BLOCK_SIZE {
        inner_pad[index] = key_block[index] ^ 0x36;
        outer_pad[index] = key_block[index] ^ 0x5c;
    }
    let mut inner = Sha256::new();
    inner.update(inner_pad);
    inner.update(SESSION_DOMAIN);
    inner.update(payload.as_bytes());
    let inner_hash = inner.finalize();
    let mut outer = Sha256::new();
    outer.update(outer_pad);
    outer.update(inner_hash);
    outer.finalize().into()
}

pub(super) fn encode_session(
    payload: &SessionPayload,
    secret: &[u8; 32],
) -> Result<String, StorageError> {
    let bytes = serde_json::to_vec(payload).map_err(|error| {
        StorageError::Invalid(format!("key portal session encode failed: {error}"))
    })?;
    let encoded = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes);
    let signature = mac(secret, &encoded);
    Ok(format!(
        "{encoded}.{}",
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(signature)
    ))
}

pub(super) fn decode_session(token: &str, secret: &[u8; 32]) -> Option<SessionPayload> {
    let (encoded, signature) = token.split_once('.')?;
    if token.len() > MAX_TOKEN_BYTES || encoded.is_empty() || signature.is_empty() {
        return None;
    }
    let signature = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(signature)
        .ok()?;
    if signature.len() != 32 || !bool::from(mac(secret, encoded).ct_eq(&signature)) {
        return None;
    }
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(encoded)
        .ok()?;
    let payload: SessionPayload = serde_json::from_slice(&bytes).ok()?;
    if payload.v != 1
        || payload.k.is_empty()
        || payload.k.len() > 128
        || payload.e <= unix_seconds()
    {
        return None;
    }
    Some(payload)
}

pub(super) fn no_store(response: &mut Response) {
    response.headers_mut().insert(
        axum::http::header::CACHE_CONTROL,
        axum::http::HeaderValue::from_static("no-store"),
    );
}

pub(super) fn token_version(
    record: &crate::infra::storage::Record,
) -> Result<String, StorageError> {
    let hash = record.bytes("token_hash")?;
    // Bind the session to the whole token hash, not a truncated prefix:
    // rotation changes the hash, and a recreated key id cannot reuse an
    // older session even on a (negligibly unlikely) 64-bit prefix collision.
    Ok(hex(hash))
}

pub(super) fn cookie_value(headers: &HeaderMap) -> Option<String> {
    // Mirror the admin refresh-cookie parser: bound the total header size
    // and reject duplicates instead of silently taking the first pair.
    let mut result: Option<String> = None;
    let mut header_bytes = 0_usize;
    for header_value in headers.get_all(axum::http::header::COOKIE).iter() {
        let raw = header_value.to_str().ok()?;
        header_bytes = header_bytes.saturating_add(raw.len());
        if header_bytes > 8192 {
            return None;
        }
        for part in raw.split(';') {
            let Some((name, value)) = part.trim().split_once('=') else {
                continue;
            };
            if name.trim() == COOKIE_NAME {
                if result.is_some() {
                    return None;
                }
                let value = value.trim();
                if value.is_empty() || value.len() > MAX_TOKEN_BYTES {
                    return None;
                }
                result = Some(value.to_owned());
            }
        }
    }
    result
}

pub(super) fn append_cookie_header(response: &mut Response, value: &str) {
    // The value is built only from our own constants plus a base64url token
    // (alphabet A-Za-z0-9_- and the '.' separator), so it always parses.
    // Fail soft instead of panicking if that invariant ever changes.
    match value.parse() {
        Ok(header_value) => {
            response
                .headers_mut()
                .append(axum::http::header::SET_COOKIE, header_value);
        }
        Err(_) => {
            tracing::warn!("refusing to set a malformed key-portal cookie header");
        }
    }
}

pub(super) fn set_cookie(response: &mut Response, token: &str, secure: bool) {
    let suffix = if secure { "; Secure" } else { "" };
    let value = format!(
        "{COOKIE_NAME}={token}; Path={COOKIE_PATH}; Max-Age={SESSION_TTL_SECONDS}; HttpOnly; SameSite=Lax{suffix}"
    );
    append_cookie_header(response, &value);
}

pub(super) fn clear_cookie(response: &mut Response, secure: bool) {
    let suffix = if secure { "; Secure" } else { "" };
    let value =
        format!("{COOKIE_NAME}=; Path={COOKIE_PATH}; Max-Age=0; HttpOnly; SameSite=Lax{suffix}");
    append_cookie_header(response, &value);
}

pub(super) async fn key_record(
    state: &crate::state::AdminRuntime,
    key_id: &str,
) -> Result<Option<crate::infra::storage::Record>, StorageError> {
    let key_id = key_id.to_owned();
    state
        .db
        .read(move |transaction| {
            let Some(record) = transaction.get::<crate::infra::storage::Record>(
                crate::infra::storage::Table::ApiKeys,
                &key_id,
            )?
            else {
                return Ok(None);
            };
            if record.boolean("enabled")? && !api_key_is_expired(&record) {
                Ok(Some(record))
            } else {
                Ok(None)
            }
        })
        .await
}

pub(super) fn key_json(
    record: &crate::infra::storage::Record,
    spent_cost_micro_usd: u64,
) -> Result<Value, StorageError> {
    let id = record.text("id")?;
    let scope = ApiKeyScope::from_record(record);
    let (allowed_providers, allowed_models) = match &scope {
        Ok(scope) => (
            json!(scope.allowed_provider_ids()),
            json!(scope.stored_model_rules()),
        ),
        Err(_) => (Value::Null, Value::Null),
    };
    Ok(json!({
        "id": id,
        "name": record.text("name")?,
        "prefix": format!("exo_{}", id.chars().take(8).collect::<String>()),
        "enabled": record.boolean("enabled")?,
        "allowed_providers": allowed_providers,
        "allowed_models": allowed_models,
        "created_at": record.text("created_at")?,
        "last_used_at": record.optional_text("last_used_at")?,
        "max_cost_micro_usd": record
            .optional_integer("max_cost_micro_usd")?
            .and_then(|value| u64::try_from(value).ok()),
        "spent_cost_micro_usd": spent_cost_micro_usd,
        "expires_at": record.optional_text("expires_at")?,
    }))
}

pub(super) fn unauthorized() -> (StatusCode, Json<Value>) {
    fail(StatusCode::UNAUTHORIZED, "key portal session required")
}

pub(super) fn missing_secret() -> (StatusCode, Json<Value>) {
    fail(
        StatusCode::SERVICE_UNAVAILABLE,
        "key portal is unavailable: no signing secret is configured",
    )
}

pub(super) async fn session_payload(
    state: &crate::state::AdminRuntime,
    headers: &HeaderMap,
) -> Option<SessionPayload> {
    let token = cookie_value(headers)?;
    let secret = signing_secret(state).await.ok()?;
    let payload = decode_session(&token, &secret)?;
    let _ = &payload;
    {
        let now = crate::state::clock::unix_seconds();
        let revoked = state
            .key_portal_revoked
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if revoked
            .get(&payload.n)
            .is_some_and(|expires| (*expires as i64) > now)
        {
            return None;
        }
    }
    // Durable revocations recorded before a restart are absent from RAM;
    // consult the persisted table so a logged-out cookie stays rejected.
    if is_revoked_persisted(state, &payload.n).await {
        return None;
    }
    Some(payload)
}

async fn is_revoked_persisted(admin: &crate::state::AdminRuntime, nonce: &str) -> bool {
    let key = nonce.to_owned();
    match admin
        .db
        .read(move |transaction| {
            transaction.get::<crate::infra::storage::Record>(
                crate::infra::storage::Table::KeyPortalRevokedSessions,
                &key,
            )
        })
        .await
    {
        Ok(Some(record)) => {
            let now = crate::state::clock::unix_seconds();
            record
                .optional_integer("expires_at")
                .ok()
                .flatten()
                .is_some_and(|expires| expires > now)
        }
        _ => false,
    }
}
