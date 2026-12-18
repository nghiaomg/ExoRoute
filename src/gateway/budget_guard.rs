//! Budget admission guard held for the whole dispatch of one request.
//!
//! Admission reads the committed lifetime spend under the per-key lock and
//! the guard is released only after the request finishes (success, failure,
//! streaming completion, or drop). Logging only enqueues the cost row, so
//! enqueue alone proves nothing about the committed counter: the telemetry
//! writer batches and may drop the row after retries. The last clone of
//! this guard therefore keeps the per-key lock in a detached task that
//! first flushes telemetry (bounded) and only then releases the lock. If
//! the flush cannot be confirmed, the task stamps the durable fail-closed
//! marker before releasing, so the next admission still refuses instead of
//! trusting a stale counter. That ordering — commit confirmed before lock
//! release — is what closes the parallel-request bypass.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::OwnedMutexGuard;

/// Bounded wait for the detached flush. Matches the interactive flush
/// budget the rest of the system uses; a stuck writer fails closed rather
/// than holding the per-key lock forever.
const COMMIT_FLUSH_TIMEOUT: Duration = Duration::from_secs(10);

struct GuardState {
    telemetry: crate::infra::telemetry::Telemetry,
    key_id: String,
    committed: AtomicBool,
}

impl GuardState {
    fn mark_committed(&self) {
        self.committed.store(true, Ordering::SeqCst);
    }

    fn commit_confirmed(&self) -> bool {
        self.committed.load(Ordering::SeqCst)
    }
}

struct ReleaseSlot {
    guard: Mutex<Option<OwnedMutexGuard<()>>>,
    state: Arc<GuardState>,
}

impl ReleaseSlot {
    fn take_guard(&self) -> Option<OwnedMutexGuard<()>> {
        self.guard
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .take()
    }

    /// Detached release: flush first (bounded), stamp the fail-closed
    /// marker when the flush cannot be confirmed, then release the lock.
    fn release_after_flush(self: Arc<Self>) {
        let slot = Arc::clone(&self);
        let state = Arc::clone(&self.state);
        tokio::spawn(async move {
            let committed = state
                .telemetry
                .flush_within_budget(COMMIT_FLUSH_TIMEOUT)
                .await
                .is_ok();
            if committed {
                state.mark_committed();
            } else {
                tracing::error!(
                    api_key_id = %state.key_id,
                    "budget cost commit was not confirmed; refusing further capped dispatch for this key until reconciliation"
                );
                state
                    .telemetry
                    .mark_budget_commit_failed(&state.key_id)
                    .await;
            }
            let guard = slot.take_guard();
            // Dropping the owned guard here releases the per-key lock only
            // after the flush (and any fail-closed stamp) has settled.
            drop(guard);
        });
    }
}

pub(crate) struct ApiKeyBudgetGuard {
    slot: Arc<ReleaseSlot>,
}

impl ApiKeyBudgetGuard {
    pub(crate) async fn acquire(
        registry: &Arc<crate::state::ApiKeyBudgetLocks>,
        key_id: &str,
        telemetry: crate::infra::telemetry::Telemetry,
    ) -> Self {
        let lock = registry.lock_for(key_id).await;
        let guard = lock.lock_owned().await;
        let state = Arc::new(GuardState {
            telemetry,
            key_id: key_id.to_owned(),
            committed: AtomicBool::new(false),
        });
        Self {
            slot: Arc::new(ReleaseSlot {
                guard: Mutex::new(Some(guard)),
                state,
            }),
        }
    }

    pub(crate) fn key_id(&self) -> &str {
        &self.slot.state.key_id
    }

    /// Confirms this request's cost commit is durable. Explicit completion
    /// paths may confirm eagerly after a successful flush; otherwise the
    /// drop path flushes in a detached task before releasing the lock.
    pub(crate) fn mark_committed(&self) {
        self.slot.state.mark_committed();
    }

    pub(crate) fn commit_confirmed(&self) -> bool {
        self.slot.state.commit_confirmed()
    }
}

impl Drop for ApiKeyBudgetGuard {
    fn drop(&mut self) {
        // Only the final `Arc<ApiKeyBudgetGuard>` clone reaches `Drop` for
        // the pointee (clones share this one allocation). Defer the lock
        // release to the flush task; if the flush cannot be confirmed the
        // task stamps the fail-closed marker before releasing.
        if self.slot.state.commit_confirmed() {
            let guard = self.slot.take_guard();
            drop(guard);
            return;
        }
        Arc::clone(&self.slot).release_after_flush();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::ApiKeyBudgetLocks;
    use crate::support::test_support::TestDatabase;

    #[tokio::test]
    async fn guard_holds_key_lock_until_drop_then_flush_releases() {
        let database = TestDatabase::open().await;
        let telemetry = crate::infra::telemetry::Telemetry::new(database.db.clone());
        let registry = Arc::new(ApiKeyBudgetLocks::new());
        let first = ApiKeyBudgetGuard::acquire(&registry, "key-a", telemetry.clone()).await;
        let lock = registry.lock_for("key-a").await;
        assert!(lock.try_lock().is_err(), "guard must hold the per-key lock");
        drop(first);
        // The detached flush task releases asynchronously; poll briefly.
        for _ in 0..200 {
            if lock.try_lock().is_ok() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("per-key lock was not released after guard drop");
    }
}
