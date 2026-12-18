use super::providers::{MAX_CODEX_REFRESH_LOCKS, ProviderRuntime};
use crate::state::{FreebuffSessionCacheEntry, ProviderUsageCacheEntry};
use std::sync::{Arc, Weak};
use tokio::sync::Mutex;

impl ProviderRuntime {
    pub async fn codex_refresh_lock(&self, credential_id: &str) -> Arc<Mutex<()>> {
        let mut locks = self.codex_refresh_locks.lock().await;
        locks.retain(|_, lock| lock.strong_count() > 0);
        if let Some(lock) = locks.get(credential_id).and_then(Weak::upgrade) {
            return lock;
        }
        if locks.len() >= MAX_CODEX_REFRESH_LOCKS {
            return self.codex_refresh_fallback_lock.clone();
        }
        let lock = Arc::new(Mutex::new(()));
        locks.insert(credential_id.to_owned(), Arc::downgrade(&lock));
        lock
    }

    /// Serializes Codex OAuth account check-and-save operations so concurrent
    /// callbacks cannot both inspect the same old key set and overwrite or
    /// duplicate the wrong account.
    pub fn codex_account_save_lock(&self) -> Arc<Mutex<()>> {
        self.codex_account_save_lock.clone()
    }

    /// Serializes token refreshes by credential for OAuth adapters whose token
    /// format is not OpenAI Codex. The shared bounded lock map has a process
    /// wide fallback when its weak-entry capacity is reached.
    pub async fn provider_token_refresh_lock(&self, credential_id: &str) -> Arc<Mutex<()>> {
        self.codex_refresh_lock(credential_id).await
    }

    pub async fn provider_usage_lock(&self, credential_id: &str) -> Arc<Mutex<()>> {
        self.provider_usage.lock(credential_id).await
    }

    pub(crate) async fn freebuff_session_lock(&self, key: [u8; 32]) -> Arc<Mutex<()>> {
        self.freebuff_sessions.lock(key).await
    }

    pub(crate) async fn cached_freebuff_session(
        &self,
        key: [u8; 32],
    ) -> Option<FreebuffSessionCacheEntry> {
        self.freebuff_sessions.cached(key).await
    }

    pub(crate) async fn cache_freebuff_session(
        &self,
        key: [u8; 32],
        entry: FreebuffSessionCacheEntry,
    ) {
        self.freebuff_sessions.insert(key, entry).await;
    }

    pub(crate) async fn invalidate_freebuff_session(&self, key: [u8; 32]) {
        self.freebuff_sessions.invalidate(key).await;
    }

    pub async fn cached_provider_usage(
        &self,
        credential_id: &str,
    ) -> Option<ProviderUsageCacheEntry> {
        self.provider_usage.cached(credential_id).await
    }

    pub(crate) fn provider_usage_cache_epoch(&self) -> Option<u64> {
        self.provider_usage.epoch()
    }

    /// Invalidate quota snapshots after provider keys are removed or restored.
    pub async fn invalidate_provider_usage_cache(&self) {
        self.provider_usage.invalidate().await;
    }

    pub async fn cache_provider_usage(
        &self,
        credential_id: String,
        entry: ProviderUsageCacheEntry,
        epoch: Option<u64>,
    ) {
        self.provider_usage
            .insert(credential_id, entry, epoch)
            .await;
    }
}
