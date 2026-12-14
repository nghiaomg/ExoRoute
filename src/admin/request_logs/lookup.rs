//! Request-log administration: paginated history, live SSE stream,
//! deletion, and cursor handling for the requests page.

use super::*;
use crate::infra::db::proxies::ProxyRecordStore;
use crate::infra::db::stores::ApiKeyStore;
use crate::infra::storage::{Database, StorageError};
use crate::state::{RequestLiveEvent, RequestLiveRow, RequestLiveSnapshot, RequestLogRecord};
use axum::response::sse::{Event, KeepAlive, Sse};
use std::collections::HashMap;
use std::convert::Infallible;

/// Resolves the display name of one API key. A key that was deleted has no name
/// to show, so the row reports the unknown-key state rather than a key id.
pub(crate) async fn lookup_request_api_key_name(db: &Database, api_key_id: &str) -> Option<String> {
    let key_id = api_key_id.to_owned();
    let lookup = db
        .read(move |transaction| {
            let Some(record) = transaction.api_key_record(&key_id)? else {
                return Ok(None);
            };
            record
                .optional_text("name")
                .map(|name| name.map(str::to_owned))
        })
        .await;
    match lookup {
        Ok(name) => name,
        Err(error) => {
            tracing::warn!(%error, "could not resolve an API key name for the live request stream");
            None
        }
    }
}

/// Resolves the display names of a batch of proxy ids with one bounded read
/// transaction: each id costs a single primary-key get, so callers pass the
/// distinct ids of one page instead of looking up per row. A proxy that was
/// deleted after a request ran resolves to `None`.
pub(crate) async fn lookup_request_proxy_names(
    db: &Database,
    proxy_ids: Vec<String>,
) -> HashMap<String, Option<String>> {
    if proxy_ids.is_empty() {
        return HashMap::new();
    }
    let lookup = db.read(move |transaction| {
        let mut names = HashMap::with_capacity(proxy_ids.len());
        for proxy_id in &proxy_ids {
            let name = match transaction.proxy_record(proxy_id)? {
                Some(proxy) => proxy.optional_text("name")?.map(str::to_owned),
                None => None,
            };
            names.insert(proxy_id.clone(), name);
        }
        Ok(names)
    });
    match lookup.await {
        Ok(names) => names,
        Err(error) => {
            tracing::warn!(%error, "could not resolve proxy names for request rows");
            HashMap::new()
        }
    }
}

/// Resolves the display name of one proxy id for the live request stream.
pub(crate) async fn lookup_request_proxy_name(db: &Database, proxy_id: &str) -> Option<String> {
    let single = vec![proxy_id.to_owned()];
    lookup_request_proxy_names(db, single)
        .await
        .remove(proxy_id)
        .flatten()
}
