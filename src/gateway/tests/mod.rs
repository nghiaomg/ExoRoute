use super::*;
use crate::{
    infra::storage::{Field, Record, Table},
    protocol::Protocol,
    support::test_support::TestDatabase,
};
use axum::{
    Json, Router, body::to_bytes, extract::State, http::HeaderMap, response::IntoResponse,
    routing::post,
};
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};
use tokio::sync::Mutex;

mod analytics;
mod antigravity_passthrough;
mod api_key_scope;
mod auth_failure_budget;
mod budget_reservation;
mod capture;
mod combo_fallback;
mod cost_fallback;
mod fallback_chat;
mod fallback_messages;
mod gemini_client;
mod key_rotation;
mod key_rpm;
mod model_effort;
mod nested_combo;
mod nested_json_body;
mod opencode_passthrough;
mod opencode_unknown_protocol;
mod protocol_selection;
mod provider_decode;
mod provider_error_response;
mod proxy_egress;
mod request_logging;
mod retry;
mod routing;
mod stream_continuity;
mod support;
