//! Per-API-key budget locks.
//!
//! The gateway budget gate is a check-then-dispatch sequence: read the
//! committed lifetime spend, compare it with the cap, then dispatch. That
//! sequence is only sound if two requests carrying the same key cannot both
//! pass the check against the same committed total. This registry gives
//! each key id a serializing lock so the gate holds one request at a time
//! per key from admission through the moment its cost is committed (or the
//! request ends without cost). Keys are independent: one capped key never
//! blocks another.
//!
//! Runtime registry discipline mirrors the freebuff session locks: weak
//! entries, opportunistic pruning, and a single fallback lock once the
//! registry is full so admission degrades to global serialization instead
//! of unbounded growth. The fallback still excludes every key-holder from
//! every other, so correctness holds at reduced concurrency.

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::Weak;
use tokio::sync::Mutex;

const MAX_KEY_BUDGET_LOCKS: usize = 2_048;

#[derive(Default)]
pub(crate) struct ApiKeyBudgetLocks {
    locks: Mutex<HashMap<String, Weak<Mutex<()>>>>,
    fallback: Arc<Mutex<()>>,
}

impl ApiKeyBudgetLocks {
    pub(crate) fn new() -> Self {
        Self::default()
    }

    /// Returns the lock serializing budget admission for `key_id`.
    pub(crate) async fn lock_for(&self, key_id: &str) -> Arc<Mutex<()>> {
        let mut locks = self.locks.lock().await;
        locks.retain(|_, lock| lock.strong_count() > 0);
        if let Some(lock) = locks.get(key_id).and_then(Weak::upgrade) {
            return lock;
        }
        if locks.len() >= MAX_KEY_BUDGET_LOCKS {
            return Arc::clone(&self.fallback);
        }
        let lock = Arc::new(Mutex::new(()));
        locks.insert(key_id.to_owned(), Arc::downgrade(&lock));
        lock
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn same_key_locks_exclude_and_different_keys_do_not() {
        let registry = ApiKeyBudgetLocks::new();
        let first = registry.lock_for("key-a").await;
        let guard = first.lock().await;
        let second = registry.lock_for("key-a").await;
        assert!(
            second.try_lock().is_err(),
            "the same key must serialize admission"
        );
        let other = registry.lock_for("key-b").await;
        assert!(
            other.try_lock().is_ok(),
            "a different key must not be blocked"
        );
        drop(guard);
        assert!(second.try_lock().is_ok(), "release admits the next request");
    }
}
