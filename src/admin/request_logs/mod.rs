//! Request-log administration split by responsibility: paginated history
//! (`query`), live SSE stream (`live`), display-name resolution (`lookup`),
//! and step-up deletion (`delete`).

pub(super) use super::errors::{ApiResult, fail, internal, internal_message};
pub(super) use super::key_portal;
pub(super) use crate::state::AppState;
pub(super) use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
};
pub(super) use serde_json::{Value, json};
pub(super) use std::time::Duration;

mod delete;
mod live;
mod lookup;
mod query;

pub(super) use delete::delete_request_logs;
pub(super) use live::request_events;
pub(super) use lookup::{
    lookup_request_api_key_name, lookup_request_proxy_name, lookup_request_proxy_names,
};
pub(super) use query::{RequestLogQuery, list_requests};

#[cfg(test)]
mod tests;
