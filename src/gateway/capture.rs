//! Optional capture of one request body and the reply the client received,
//! for keys the operator is currently debugging. Bytes pass through untouched;
//! only bounded copies are kept, encrypted at rest.

use crate::infra::db::request_captures::{self, StoredCapture};
use crate::infra::storage::Database;
use crate::protocol::Protocol;
use crate::security::{SecretContext, encrypt_for_storage};
use axum::body::Body;
use futures_util::StreamExt;
use std::sync::{Arc, LazyLock, Mutex};
use tokio::sync::Semaphore;

const MAX_REQUEST_BYTES: usize = 128 * 1024;
const MAX_RESPONSE_BYTES: usize = 64 * 1024;
/// Captures waiting to be written; further ones are skipped, not queued.
static WRITES: LazyLock<Arc<Semaphore>> = LazyLock::new(|| Arc::new(Semaphore::new(16)));

#[derive(Default)]
struct Copied {
    bytes: Vec<u8>,
    truncated: bool,
}

impl Copied {
    fn push(&mut self, chunk: &[u8], limit: usize) {
        let room = limit - self.bytes.len();
        self.truncated |= chunk.len() > room;
        self.bytes
            .extend_from_slice(&chunk[..chunk.len().min(room)]);
    }
}

fn lock(copy: &Mutex<Copied>) -> std::sync::MutexGuard<'_, Copied> {
    // Only held for a bounded copy, never across an await.
    copy.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn tee(body: Body, copy: Arc<Mutex<Copied>>, limit: usize, guard: Option<Pending>) -> Body {
    let mut chunks = body.into_data_stream();
    Body::from_stream(async_stream::stream! {
        let _guard = guard;
        while let Some(chunk) = chunks.next().await {
            if let Ok(bytes) = &chunk {
                lock(&copy).push(bytes, limit);
            }
            yield chunk;
        }
    })
}

/// Writes the capture when the reply ends, including when the client leaves.
struct Pending {
    db: Database,
    master_key: [u8; 32],
    id: String,
    protocol: Protocol,
    request: Arc<Mutex<Copied>>,
    response: Arc<Mutex<Copied>>,
}

impl Drop for Pending {
    fn drop(&mut self) {
        let Ok(permit) = Arc::clone(&WRITES).try_acquire_owned() else {
            tracing::warn!("request capture skipped: too many pending writes");
            return;
        };
        let Ok(runtime) = tokio::runtime::Handle::try_current() else {
            return;
        };
        let request = std::mem::take(&mut *lock(&self.request));
        let response = std::mem::take(&mut *lock(&self.response));
        let (db, key, id) = (self.db.clone(), self.master_key, self.id.clone());
        let protocol = self.protocol.as_str().to_owned();
        runtime.spawn(async move {
            let _permit = permit;
            let seal = |field: &'static str, bytes: &[u8]| {
                let context = SecretContext::new("request_captures", &id, field);
                encrypt_for_storage(Some(&key), &context, &String::from_utf8_lossy(bytes))
            };
            let (Ok(sealed_request), Ok(sealed_response)) = (
                seal("request", &request.bytes),
                seal("response", &response.bytes),
            ) else {
                tracing::warn!("request capture could not be encrypted");
                return;
            };
            let capture = StoredCapture {
                id: id.clone(),
                created_at: crate::support::clock::unix_seconds(),
                protocol,
                request: sealed_request,
                response: sealed_response,
                request_truncated: request.truncated,
                response_truncated: response.truncated,
            };
            if let Err(error) = request_captures::save(&db, capture).await {
                tracing::warn!(%error, "request capture could not be stored");
            }
        });
    }
}

pub(super) struct Capture {
    pending: Pending,
}

impl Capture {
    pub(super) fn new(db: Database, master_key: [u8; 32], id: &str, protocol: Protocol) -> Self {
        Self {
            pending: Pending {
                db,
                master_key,
                id: id.to_owned(),
                protocol,
                request: Arc::default(),
                response: Arc::default(),
            },
        }
    }

    pub(super) fn request_body(&self, body: Body) -> Body {
        tee(
            body,
            Arc::clone(&self.pending.request),
            MAX_REQUEST_BYTES,
            None,
        )
    }

    pub(super) fn response_body(self, body: Body) -> Body {
        let copy = Arc::clone(&self.pending.response);
        tee(body, copy, MAX_RESPONSE_BYTES, Some(self.pending))
    }
}
