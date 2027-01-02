//! Helpers shared by the providers that sign in with an account, and the
//! dashboard sign-in panels.
//!
//! Each provider's own account records, token refresh and sign-in flow live in
//! `provider_adapters/<provider>/auth/`.

pub(crate) mod panels;

/// Refresh this far ahead of the recorded expiry so a token never expires
/// mid-request.
pub(crate) const REFRESH_LEAD_SECONDS: i64 = 5 * 60;

/// Decodes the payload segment of a JWT without verifying it — callers must
/// treat the claims as display metadata only, never as proof of identity.
pub(crate) fn jwt_claims(token: &str) -> Option<serde_json::Value> {
    use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
    let payload = token.split('.').nth(1)?;
    let bytes = URL_SAFE_NO_PAD.decode(payload).ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// RFC 7636 S256 code challenge for a PKCE verifier.
pub(crate) fn pkce_challenge(verifier: &str) -> String {
    use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
    use sha2::{Digest, Sha256};
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

/// Trims optional account metadata, rejecting empty, over-512-byte, or
/// control-character values.
pub(crate) fn bounded_opt(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| {
            !value.is_empty() && value.len() <= 512 && !value.chars().any(char::is_control)
        })
        .map(str::to_owned)
}

/// Current Unix time in seconds; see [`crate::support::clock::unix_seconds`].
pub(crate) fn unix_now() -> i64 {
    crate::support::clock::unix_seconds()
}
