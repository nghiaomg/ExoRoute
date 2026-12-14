//! Key-portal session revocation on `AppState`: bounded in-memory nonce
//! cache plus the durable LMDB mirror. Moved out of `state/mod.rs` along
//! the key-portal boundary; methods only touch the revoked-session set
//! owned by `AdminRuntime` and its database.

use super::AppState;

impl AppState {
    /// Remembers a logged-out key-portal session nonce until its expiry. The
    /// set is bounded; expired entries are pruned before an eviction is needed.
    pub(crate) fn revoke_key_portal_session(&self, nonce: &str, expiry: u64) {
        const MAX_REVOKED_SESSIONS: usize = 4096;
        let now = self.clock.now_unix_seconds().max(0) as u64;
        let mut revoked = self
            .admin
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

    /// True when the session nonce was logged out and has not yet expired.
    pub(crate) fn is_key_portal_session_revoked(&self, nonce: &str) -> bool {
        let now = self.clock.now_unix_seconds().max(0) as u64;
        self.admin
            .key_portal_revoked
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(nonce)
            .is_some_and(|expires| *expires > now)
    }

    /// Remembers a logged-out key-portal session nonce until its expiry. The
    /// set is bounded; expired entries are pruned before an eviction is needed.
    /// The revocation is persisted to LMDB so it survives restart; a database
    /// failure still records the in-memory entry and reports the error to the
    /// caller instead of silently pretending the logout is durable.
    pub(crate) async fn revoke_key_portal_session_persisted(
        &self,
        nonce: &str,
        expiry: u64,
    ) -> Result<(), crate::infra::storage::StorageError> {
        self.revoke_key_portal_session(nonce, expiry);
        let key = nonce.to_owned();
        self.admin
            .db
            .write(move |transaction| {
                transaction.put(
                    crate::infra::storage::Table::KeyPortalRevokedSessions,
                    &key,
                    &crate::infra::storage::Record::new().with(
                        "expires_at",
                        crate::infra::storage::Field::I64(
                            i64::try_from(expiry).unwrap_or(i64::MAX),
                        ),
                    ),
                )
            })
            .await
    }

    /// True when the session nonce was logged out and has not yet expired.
    /// Checks the durable table first so a revocation recorded before a
    /// restart (and therefore absent from the RAM cache) still applies.
    pub(crate) async fn is_key_portal_session_revoked_persisted(&self, nonce: &str) -> bool {
        if self.is_key_portal_session_revoked(nonce) {
            return true;
        }
        let key = nonce.to_owned();
        match self
            .admin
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
                let now = self.clock.now_unix_seconds();
                record
                    .optional_integer("expires_at")
                    .ok()
                    .flatten()
                    .is_some_and(|expires| expires > now)
            }
            _ => false,
        }
    }
}
