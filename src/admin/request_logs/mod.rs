//! Request-log administration split by responsibility: paginated history
//! (`query`), live SSE stream (`live`), display-name resolution (`lookup`),
//! and step-up deletion (`delete`).
#[cfg(test)]
pub(super) use analysis::{AnalysisQuery, error_shape};
#[cfg(test)]
pub(super) use lookup::lookup_request_api_key_name;
#[cfg(test)]
pub(super) use query::RequestLogQuery;

pub(super) use super::errors::{ApiResult, fail, internal, internal_message};
pub(super) use super::key_portal;
pub(super) use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
};
pub(super) use serde_json::{Value, json};
pub(super) use std::time::Duration;

mod analysis;
mod captured;
mod delete;
mod live;
mod lookup;
mod query;

pub(super) use analysis::analyze_requests;
pub(super) use captured::{delete_capture, get_capture};
pub(super) use delete::delete_request_logs;
pub(super) use live::request_events;
pub(super) use query::list_requests;

#[cfg(test)]
mod tests;
