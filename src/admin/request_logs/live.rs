//! Request-log administration: paginated history, live SSE stream,
//! deletion, and cursor handling for the requests page.

use super::lookup::{lookup_request_api_key_name, lookup_request_proxy_name};
use super::*;
use crate::infra::storage::{Database, Record, StorageError, Table};
use crate::state::{RequestLiveEvent, RequestLiveRow, RequestLiveSnapshot, RequestLogRecord};
use axum::response::IntoResponse;
use axum::response::sse::{Event, KeepAlive, Sse};
use std::collections::HashMap;
use std::convert::Infallible;

const REQUEST_LIVE_STREAM_DURATION: Duration = Duration::from_secs(5 * 60);

/// Upper bound on the API key names one live stream remembers. Reaching it
/// clears the cache instead of growing it, which keeps a burst of one-off keys
/// from pinning memory for the lifetime of the connection.
const MAX_REQUEST_LIVE_KEY_NAMES: usize = 512;

/// Per-connection cache of API key ids to display names.
///
/// A live row carries only the key id, and each lookup costs an LMDB operation
/// slot that the gateway's own database work also needs, so a request that
/// starts and finishes between two dashboard repaints must not be resolved
/// twice. A renamed key keeps its old name for the life of one connection
/// (five minutes at most); the request history list always joins the current
/// name.
#[derive(Default)]
struct RequestLiveKeyNames {
    names: HashMap<String, Option<String>>,
}

impl RequestLiveKeyNames {
    async fn resolve(&mut self, db: &Database, api_key_id: Option<&str>) -> Option<String> {
        let api_key_id = api_key_id?;
        if let Some(name) = self.names.get(api_key_id) {
            return name.clone();
        }
        if self.names.len() >= MAX_REQUEST_LIVE_KEY_NAMES {
            self.names.clear();
        }
        let name = lookup_request_api_key_name(db, api_key_id).await;
        self.names.insert(api_key_id.to_owned(), name.clone());
        name
    }
}

/// Per-connection cache of proxy ids to display names, mirroring
/// [`RequestLiveKeyNames`]: one lookup per distinct proxy, and a proxy renamed
/// mid-connection keeps its old name for at most the five-minute stream
/// lifetime.
#[derive(Default)]
struct RequestLiveProxyNames {
    names: HashMap<String, Option<String>>,
}

impl RequestLiveProxyNames {
    async fn resolve(&mut self, db: &Database, proxy_id: Option<&str>) -> Option<String> {
        let proxy_id = proxy_id?;
        if let Some(name) = self.names.get(proxy_id) {
            return name.clone();
        }
        if self.names.len() >= MAX_REQUEST_LIVE_KEY_NAMES {
            self.names.clear();
        }
        let name = lookup_request_proxy_name(db, proxy_id).await;
        self.names.insert(proxy_id.to_owned(), name.clone());
        name
    }
}

pub(crate) async fn request_events(
    State(admin): State<crate::state::AdminRuntime>,
    State(live): State<std::sync::Arc<crate::state::RequestLiveRegistry>>,
    State(shutdown): State<tokio::sync::watch::Sender<bool>>,
) -> Result<impl IntoResponse, (StatusCode, Json<Value>)> {
    let db = admin.db.clone();
    let connection_permit = admin
        .admin_upstream_event_streams
        .clone()
        .try_acquire_owned()
        .map_err(|_| {
            fail(
                StatusCode::TOO_MANY_REQUESTS,
                "The ExoRoute API is busy. Try again shortly.",
            )
        })?;
    // Subscribe before taking the snapshot so events that race the initial
    // read remain queued and can be applied after the snapshot.
    let mut updates = live.subscribe();
    let initial = live.snapshot();
    let events = async_stream::stream! {
        let _connection_permit = connection_permit;
        let mut shutdown = shutdown.subscribe();
        let mut names = RequestLiveKeyNames::default();
        let mut proxy_names = RequestLiveProxyNames::default();
        yield Ok::<Event, Infallible>(request_live_snapshot_event(&db, &mut names, &initial).await);

        let max_duration = tokio::time::sleep(REQUEST_LIVE_STREAM_DURATION);
        tokio::pin!(max_duration);
        loop {
            tokio::select! {
                _ = &mut max_duration => break,
                changed = shutdown.changed() => {
                    if changed.is_err() || *shutdown.borrow() {
                        break;
                    }
                }
                update = updates.recv() => {
                    match update {
                        Ok(update) => yield Ok(request_live_event(&db, &mut names, &mut proxy_names, update).await),
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                            let snapshot = live.snapshot();
                            yield Ok(request_live_snapshot_event(&db, &mut names, &snapshot).await);
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                    }
                }
            }
        }
    };
    Ok(Sse::new(events).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(30))
            .text("keep-alive"),
    ))
}

async fn request_live_snapshot_event(
    db: &Database,
    names: &mut RequestLiveKeyNames,
    snapshot: &RequestLiveSnapshot,
) -> Event {
    let mut requests = Vec::with_capacity(snapshot.requests.len());
    for row in &snapshot.requests {
        let name = names.resolve(db, row.api_key_id.as_deref()).await;
        requests.push(request_live_row_value(row, name.as_deref()));
    }
    let payload = json!({
        "requests": requests,
        "truncated": snapshot.truncated,
        "limit": snapshot.limit,
        "active_count": snapshot.active_count,
    });
    request_sse_event("request-snapshot", payload)
}

async fn request_live_event(
    db: &Database,
    names: &mut RequestLiveKeyNames,
    proxy_names: &mut RequestLiveProxyNames,
    event: RequestLiveEvent,
) -> Event {
    match event {
        RequestLiveEvent::Started { row, active_count } => {
            let name = names.resolve(db, row.api_key_id.as_deref()).await;
            let mut payload = request_live_row_value(&row, name.as_deref());
            payload["active_count"] = json!(active_count);
            request_sse_event("request-started", payload)
        }
        RequestLiveEvent::Updated {
            live_id,
            provider_id,
            latest_log_id,
            input_tokens,
            output_tokens,
            cached_tokens,
            cache_input_tokens,
            reasoning_effort,
        } => request_sse_event(
            "request-updated",
            json!({
                "live_id": live_id,
                "provider_id": provider_id,
                "latest_log_id": latest_log_id,
                "input_tokens": input_tokens,
                "output_tokens": output_tokens,
                "cached_tokens": cached_tokens,
                "cache_input_tokens": cache_input_tokens,
                "reasoning_effort": reasoning_effort,
            }),
        ),
        RequestLiveEvent::Finished {
            live_id,
            request,
            finished_at_ms,
            active_count,
        } => {
            let api_key_name = match request
                .as_ref()
                .and_then(|record| record.api_key_id.as_deref())
            {
                Some(api_key_id) => names.resolve(db, Some(api_key_id)).await,
                None => None,
            };
            let proxy_name = match request
                .as_ref()
                .and_then(|record| record.proxy_id.as_deref())
            {
                Some(proxy_id) => proxy_names.resolve(db, Some(proxy_id)).await,
                None => None,
            };
            request_sse_event(
                "request-finished",
                json!({
                    "live_id": live_id,
                    "request": request.as_ref().map(|record| {
                        request_log_value(
                            record,
                            finished_at_ms,
                            api_key_name.as_deref(),
                            proxy_name.as_deref(),
                        )
                    }),
                    "finished_at_ms": finished_at_ms,
                    "active_count": active_count,
                }),
            )
        }
        RequestLiveEvent::Capacity {
            truncated,
            limit,
            active_count,
        } => request_sse_event(
            "request-capacity",
            json!({"truncated":truncated,"limit":limit,"active_count":active_count}),
        ),
    }
}

fn request_sse_event(name: &'static str, payload: Value) -> Event {
    Event::default().event(name).data(payload.to_string())
}

fn request_live_row_value(row: &RequestLiveRow, api_key_name: Option<&str>) -> Value {
    // A started row is created before target preparation, so the proxy the
    // attempt will egress through is not known yet; the request-finished
    // event carries the resolved proxy_id and proxy_name.
    json!({
        "live": true,
        "id": row.id,
        "live_id": row.live_id,
        "request_id": row.request_id,
        "route_alias": row.route_alias,
        "provider_id": row.provider_id,
        "provider_credential_id": row.provider_credential_id,
        "api_key_id": row.api_key_id,
        "api_key_name": api_key_name,
        "model": row.model,
        "client_protocol": row.client_protocol,
        "upstream_protocol": row.upstream_protocol,
        "proxy_id": null,
        "proxy_name": null,
        "status": null,
        "duration_ms": null,
        "input_tokens": row.input_tokens,
        "output_tokens": row.output_tokens,
        "cached_tokens": row.cached_tokens,
        "cache_input_tokens": row.cache_input_tokens,
        "reasoning_effort": row.reasoning_effort,
        "cost_micro_usd": null,
        "error": null,
        "created_at": null,
        "started_at_ms": row.started_at_ms,
    })
}

fn request_log_value(
    record: &RequestLogRecord,
    finished_at_ms: i64,
    api_key_name: Option<&str>,
    proxy_name: Option<&str>,
) -> Value {
    json!({
        "live": false,
        "id": record.id,
        "request_id": record.request_id,
        "route_alias": record.route_alias,
        "provider_id": record.provider_id,
        "provider_credential_id": record.provider_credential_id,
        "api_key_id": record.api_key_id,
        "api_key_name": api_key_name,
        "model": record.model,
        "client_protocol": record.client_protocol,
        "upstream_protocol": record.upstream_protocol,
        "proxy_id": record.proxy_id,
        "proxy_name": proxy_name,
        "status": record.status,
        "duration_ms": record.duration_ms,
        "input_tokens": record.input_tokens,
        "output_tokens": record.output_tokens,
        "cached_tokens": record.cached_tokens,
        "cache_input_tokens": record.cache_input_tokens,
        "reasoning_effort": record.reasoning_effort,
        "cost_micro_usd": record.cost_micro_usd,
        "error": record.error,
        "created_at": null,
        "finished_at_ms": finished_at_ms,
    })
}
