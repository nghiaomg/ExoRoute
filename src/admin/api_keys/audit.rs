//! Audit events for gateway API-key lifecycle mutations.
//!
//! Every create/rotate/delete and every widening update emits one
//! structured event on the `exoroute::audit::api_keys` target. Records
//! carry only non-secret attribution: the admin session family, the
//! target key id, the operation, and coarse change flags. Secrets, token
//! hashes, step-up proofs, and scope payloads are never logged here.

pub(crate) fn audit_api_key_event(
    family_id: Option<&str>,
    operation: &str,
    key_id: &str,
    detail: &str,
) {
    tracing::info!(
        target: "exoroute::audit::api_keys",
        admin_family = family_id.unwrap_or("unknown"),
        operation,
        api_key_id = key_id,
        detail,
        "api key lifecycle mutation"
    );
}
