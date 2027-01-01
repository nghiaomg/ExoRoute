//! Single CAS-commit-publish owner for runtime settings.
//!
//! Every settings domain goes through validate -> compare-and-swap write ->
//! publish-after-commit here, in a detached task, so a client disconnect
//! cannot leave the database committed but the runtime snapshot stale.
//! Callers pass a publish closure that only runs after a successful commit.

use std::sync::Arc;

use crate::infra::storage::StorageError;
use tokio::sync::Mutex;

/// Runs `commit` under `update_lock` in a detached task, then `publish`
/// with the committed value. Returns the commit result to the caller.
/// A lost CAS (`Ok(None)`) never publishes.
pub async fn commit_and_publish<T, Fut, Publish>(
    update_lock: Arc<Mutex<()>>,
    commit: Fut,
    publish: Publish,
) -> Result<Option<T>, StorageError>
where
    T: Send + 'static,
    Fut: std::future::Future<Output = Result<Option<T>, StorageError>> + Send + 'static,
    Publish: FnOnce(&T) + Send + 'static,
{
    tokio::spawn(async move {
        let _guard = update_lock.lock().await;
        let result = commit.await?;
        if let Some(value) = &result {
            publish(value);
        }
        Ok(result)
    })
    .await
    .map_err(|error| StorageError::Task(format!("settings update task failed: {error}")))?
}
