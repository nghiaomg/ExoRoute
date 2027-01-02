//! Self-service API-key portal: isolated read-only session and statistics.
//!
//! A key holder proves possession of the raw `exo_...` key once, then receives
//! a signed opaque cookie bound to that key id. No raw key is stored in the
//! cookie or returned in any response. Every request re-reads the key row, so
//! a disabled or removed key loses access immediately. Routes live outside the
//! admin middleware and never share the admin cookie name.

use super::*;
use crate::infra::storage::StorageError;
use axum::{
    http::{HeaderMap, StatusCode},
    response::Response,
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

pub(super) const COOKIE_NAME: &str = "exoroute_key_session";
pub(super) const COOKIE_PATH: &str = "/api/v1/key-portal";
pub(super) const SESSION_TTL_SECONDS: u64 = 24 * 60 * 60;
pub(super) const MAX_TOKEN_BYTES: usize = 2048;
pub(super) const SESSION_DOMAIN: &[u8] = b"exoroute-key-portal-v1";

/// Label that binds the cookie-signing key derived from the master key to its
/// purpose. Credential encryption uses the master key directly and is unchanged.
const COOKIE_KEY_INFO: &[u8] = b"exoroute-key-portal-cookie-signing-v1";

/// Expired revocation rows checked per sweep, so a logout never scans the
/// whole table.
pub(super) const REVOCATION_SWEEP_BATCH: usize = 256;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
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
    crate::support::clock::unix_seconds().max(0) as u64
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
    let now = crate::support::clock::unix_seconds().max(0) as u64;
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
        return Ok(derive_cookie_signing_key(&master_key));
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

/// HMAC-SHA256 (RFC 2104) over the concatenation of `parts`.
fn hmac_sha256(key: &[u8], parts: &[&[u8]]) -> [u8; 32] {
    const BLOCK_SIZE: usize = 64;
    let mut key_block = [0_u8; BLOCK_SIZE];
    if key.len() > BLOCK_SIZE {
        key_block[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }
    let mut inner_pad = [0_u8; BLOCK_SIZE];
    let mut outer_pad = [0_u8; BLOCK_SIZE];
    for index in 0..BLOCK_SIZE {
        inner_pad[index] = key_block[index] ^ 0x36;
        outer_pad[index] = key_block[index] ^ 0x5c;
    }
    let mut inner = Sha256::new();
    inner.update(inner_pad);
    for part in parts {
        inner.update(part);
    }
    let inner_hash = inner.finalize();
    let mut outer = Sha256::new();
    outer.update(outer_pad);
    outer.update(inner_hash);
    outer.finalize().into()
}

/// HKDF-SHA256 (RFC 5869) for a single 32-byte output block: extract with an
/// all-zero salt, then expand with the purpose label.
pub(super) fn derive_cookie_signing_key(master_key: &[u8; 32]) -> [u8; 32] {
    let pseudo_random_key = hmac_sha256(&[0_u8; 32], &[master_key]);
    hmac_sha256(&pseudo_random_key, &[COOKIE_KEY_INFO, &[1_u8]])
}

pub(super) fn mac(secret: &[u8; 32], payload: &str) -> [u8; 32] {
    hmac_sha256(secret, &[SESSION_DOMAIN, payload.as_bytes()])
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

pub(super) fn unauthorized() -> (StatusCode, Json<Value>) {
    fail(StatusCode::UNAUTHORIZED, "key portal session required")
}

pub(super) fn missing_secret() -> (StatusCode, Json<Value>) {
    fail(
        StatusCode::SERVICE_UNAVAILABLE,
        "key portal is unavailable: no signing secret is configured",
    )
}

/// The session named by a correctly signed, unexpired cookie. Revocation is
/// not consulted here, so logout can still end a session it cannot read back.
pub(super) async fn verified_session(
    state: &crate::state::AdminRuntime,
    headers: &HeaderMap,
) -> Option<SessionPayload> {
    let token = cookie_value(headers)?;
    let secret = signing_secret(state).await.ok()?;
    decode_session(&token, &secret)
}

/// The session a request may use. Any failure to read the revocation state
/// refuses the session: an unreadable list must never mean "not revoked".
pub(super) async fn session_payload(
    state: &crate::state::AdminRuntime,
    headers: &HeaderMap,
) -> Option<SessionPayload> {
    let payload = verified_session(state, headers).await?;
    {
        let now = crate::support::clock::unix_seconds();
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
    match is_revoked_persisted(state, &payload.n).await {
        Ok(false) => Some(payload),
        Ok(true) => None,
        Err(error) => {
            tracing::warn!(%error, "key-portal session refused: revocation state could not be read");
            None
        }
    }
}

async fn is_revoked_persisted(
    admin: &crate::state::AdminRuntime,
    nonce: &str,
) -> Result<bool, crate::infra::storage::StorageError> {
    let key = nonce.to_owned();
    let record = admin
        .db
        .read(move |transaction| {
            transaction.get::<crate::infra::storage::Record>(
                crate::infra::storage::Table::KeyPortalRevokedSessions,
                &key,
            )
        })
        .await?;
    let now = crate::support::clock::unix_seconds();
    Ok(match record {
        Some(record) => record
            .optional_integer("expires_at")?
            .is_some_and(|expires| expires > now),
        None => false,
    })
}

/// Deletes revocation rows whose session has expired, at most
/// [`REVOCATION_SWEEP_BATCH`] rows per call. A cursor carries the scan on to
/// the next batch, so every row is reached over successive calls.
pub(super) async fn sweep_expired_revocations(
    admin: &crate::state::AdminRuntime,
) -> Result<usize, crate::infra::storage::StorageError> {
    let after = admin
        .key_portal_revocation_cursor
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    let now = crate::support::clock::unix_seconds();
    let (removed, next_cursor) = admin
        .db
        .write(move |transaction| {
            let rows: Vec<(String, crate::infra::storage::Record)> = transaction
                .scan_prefix_after(
                    crate::infra::storage::Table::KeyPortalRevokedSessions,
                    "",
                    after.as_deref(),
                    REVOCATION_SWEEP_BATCH,
                )?;
            let next_cursor = if rows.len() < REVOCATION_SWEEP_BATCH {
                None
            } else {
                rows.last().map(|(key, _)| key.clone())
            };
            let mut removed = 0;
            for (key, record) in rows {
                let expired = record
                    .optional_integer("expires_at")?
                    .is_none_or(|expires| expires <= now);
                if expired
                    && transaction
                        .delete(crate::infra::storage::Table::KeyPortalRevokedSessions, &key)?
                {
                    removed += 1;
                }
            }
            Ok((removed, next_cursor))
        })
        .await?;
    *admin
        .key_portal_revocation_cursor
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = next_cursor;
    Ok(removed)
}
