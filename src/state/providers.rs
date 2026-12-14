//! Provider runtime slice: usage cache, freebuff sessions, RPM, token cache.
//! Owned by `AppState::providers`; adapters receive it via `AdapterServices`.

use super::freebuff::FreebuffSessionRuntime;
use super::local_rpm::ProviderRpmTracker;
use super::provider_usage::ProviderUsageRuntime;
use crate::infra::storage::Database;
use crate::security::egress::ProviderClientCache;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};
use tokio::sync::{Mutex as AsyncMutex, Semaphore};

pub(crate) const MAX_CODEX_REFRESH_LOCKS: usize = 256;

#[derive(Clone)]
pub(crate) struct CachedVertexToken {
    pub access_token: String,
    pub expires_at: Instant,
}

#[derive(Default)]
pub(crate) struct VertexTokenCache {
    inner: Arc<Mutex<HashMap<String, CachedVertexToken>>>,
}

impl VertexTokenCache {
    pub(crate) fn cached(&self, credential_id: &str) -> Option<String> {
        let cache = self.inner.lock().ok()?;
        let t = cache.get(credential_id)?;
        (t.expires_at > crate::state::clock::now_instant()).then(|| t.access_token.clone())
    }
    pub(crate) fn store(&self, credential_id: &str, access_token: String, lifetime: Duration) {
        let Ok(mut cache) = self.inner.lock() else {
            return;
        };
        let now = crate::state::clock::now_instant();
        cache.retain(|_, t| t.expires_at > now);
        const MAX_CACHED_TOKENS: usize = 256;
        if cache.len() >= MAX_CACHED_TOKENS && !cache.contains_key(credential_id) {
            if let Some(oldest) = cache
                .iter()
                .min_by_key(|(_, t)| t.expires_at)
                .map(|(k, _)| k.clone())
            {
                cache.remove(&oldest);
            }
        }
        const MARGIN: Duration = Duration::from_secs(300);
        const MAX_LIFETIME: Duration = Duration::from_secs(3600);
        let lifetime = lifetime.min(MAX_LIFETIME).saturating_sub(MARGIN);
        if lifetime.is_zero() {
            return;
        }
        cache.insert(
            credential_id.to_owned(),
            CachedVertexToken {
                access_token,
                expires_at: now + lifetime,
            },
        );
    }
    pub(crate) fn reset(&self) {
        if let Ok(mut c) = self.inner.lock() {
            c.clear();
        }
    }
}

#[derive(Clone)]
pub(crate) struct ProviderRuntime {
    pub(crate) db: Database,
    pub(crate) provider_usage: Arc<ProviderUsageRuntime>,
    pub(crate) freebuff_sessions: Arc<FreebuffSessionRuntime>,
    pub(crate) local_provider_rpm_tracker: Arc<AsyncMutex<ProviderRpmTracker>>,
    pub(crate) codex_refresh_locks: Arc<AsyncMutex<HashMap<String, Weak<AsyncMutex<()>>>>>,
    pub(crate) codex_refresh_fallback_lock: Arc<AsyncMutex<()>>,
    pub(crate) codex_account_save_lock: Arc<AsyncMutex<()>>,
    pub(crate) client_cache: Arc<ProviderClientCache>,
    pub(crate) vertex_tokens: Arc<VertexTokenCache>,
    pub(crate) acp_sessions: Arc<Semaphore>,
}

impl ProviderRuntime {
    pub(crate) fn new(db: Database, started_at: Instant) -> Self {
        Self {
            db,
            provider_usage: Arc::new(ProviderUsageRuntime::new()),
            freebuff_sessions: Arc::new(FreebuffSessionRuntime::new()),
            local_provider_rpm_tracker: Arc::new(AsyncMutex::new(ProviderRpmTracker::new(
                started_at,
            ))),
            codex_refresh_locks: Arc::new(AsyncMutex::new(HashMap::new())),
            codex_refresh_fallback_lock: Arc::new(AsyncMutex::new(())),
            codex_account_save_lock: Arc::new(AsyncMutex::new(())),
            client_cache: Arc::new(ProviderClientCache::new()),
            vertex_tokens: Arc::new(VertexTokenCache::default()),
            acp_sessions: Arc::new(Semaphore::new(4)),
        }
    }
    pub(crate) fn try_acquire_acp_session(
        &self,
    ) -> Result<tokio::sync::OwnedSemaphorePermit, String> {
        self.acp_sessions.clone().try_acquire_owned().map_err(|_| "the Devin CLI transport is already running its maximum number of concurrent sessions".to_owned())
    }
    pub(crate) async fn reset_caches(&self) {
        self.client_cache.reset().await;
        self.vertex_tokens.reset();
    }
}
