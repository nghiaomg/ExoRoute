//! Request-log administration split by responsibility: paginated history
//! (`query`), live SSE stream (`live`), display-name resolution (`lookup`),
//! and step-up deletion (`delete`).

pub(super) use super::errors::{ApiResult, fail, internal, internal_message};
pub(super) use super::key_portal;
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
pub(super) use query::list_requests;
pub(super) use query::recent_requests_page;

#[cfg(test)]
mod tests;
