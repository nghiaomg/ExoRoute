//! Chats the operator chose to save, encrypted at rest with the master key.
//! Attachments are not stored.

use super::errors::{ApiResult, fail, internal, internal_message};
use crate::infra::db::conversations::{self, MAX_CONVERSATIONS, SaveOutcome, StoredConversation};
use crate::security::{SecretContext, decrypt_secret, encrypt_for_storage};
use crate::state::AdminRuntime;
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const MAX_MESSAGES: usize = 200;
const MAX_TRANSCRIPT_BYTES: usize = 512 * 1024;
const MAX_TITLE_CHARS: usize = 120;
const MAX_LABEL_CHARS: usize = 256;
const MAX_QUERY_CHARS: usize = 128;

#[derive(Debug, Deserialize, Serialize, PartialEq)]
pub(crate) struct ReplyStats {
    #[serde(rename = "inputTokens")]
    input_tokens: Option<u64>,
    #[serde(rename = "outputTokens")]
    output_tokens: Option<u64>,
    #[serde(rename = "costMicroUsd")]
    cost_micro_usd: Option<i64>,
    #[serde(rename = "durationMs")]
    duration_ms: i64,
    #[serde(rename = "firstOutputMs")]
    first_output_ms: Option<i64>,
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Role {
    User,
    Assistant,
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
pub(crate) struct Message {
    pub(super) role: Role,
    pub(super) text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) reasoning: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) error: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) stats: Option<ReplyStats>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct ConversationInput {
    pub(super) title: String,
    pub(super) model_label: String,
    pub(super) messages: Vec<Message>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct ConversationPatch {
    pub(super) title: Option<String>,
    pub(super) pinned: Option<bool>,
}

#[derive(Debug, Deserialize, Default)]
pub(crate) struct ListQuery {
    pub(super) q: Option<String>,
}

type ApiError = (StatusCode, Json<Value>);

fn context(id: &str, field: &'static str) -> SecretContext {
    SecretContext::new("conversations", id, field)
}

fn require_master_key(state: &AdminRuntime) -> Result<[u8; 32], ApiError> {
    state.config.master_key.ok_or_else(|| {
        fail(
            StatusCode::CONFLICT,
            "Set EXOROUTE_MASTER_KEY before saving conversations.",
        )
    })
}

fn seal(key: &[u8; 32], id: &str, field: &'static str, value: &str) -> Result<Vec<u8>, ApiError> {
    encrypt_for_storage(Some(key), &context(id, field), value).map_err(internal_message)
}

fn unseal(key: &[u8; 32], id: &str, field: &'static str, value: &[u8]) -> Result<String, ApiError> {
    decrypt_secret(Some(key), &context(id, field), Some(value))
        .map_err(internal_message)?
        .ok_or_else(|| internal_message("stored conversation is empty".to_owned()))
}

fn clipped(value: &str, limit: usize) -> String {
    value.trim().chars().take(limit).collect()
}

fn checked_title(title: &str) -> Result<String, ApiError> {
    let title = clipped(title, MAX_TITLE_CHARS);
    if title.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "A title is required."));
    }
    Ok(title)
}

fn transcript(messages: &[Message]) -> Result<String, ApiError> {
    let too_large = || {
        fail(
            StatusCode::PAYLOAD_TOO_LARGE,
            "This conversation is too large to save.",
        )
    };
    if messages.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "Nothing to save."));
    }
    if messages.len() > MAX_MESSAGES {
        return Err(too_large());
    }
    let encoded = serde_json::to_string(messages).map_err(internal)?;
    if encoded.len() > MAX_TRANSCRIPT_BYTES {
        return Err(too_large());
    }
    Ok(encoded)
}

fn messages_of(key: &[u8; 32], stored: &StoredConversation) -> Result<Vec<Message>, ApiError> {
    serde_json::from_str(&unseal(key, &stored.id, "transcript", &stored.transcript)?)
        .map_err(internal)
}

fn summary(stored: &StoredConversation, title: &str) -> Value {
    json!({
        "id": stored.id,
        "title": title,
        "model_label": stored.model_label,
        "pinned": stored.pinned,
        "updated_ms": stored.updated_ms,
    })
}

pub(crate) async fn list_conversations(
    State(state): State<AdminRuntime>,
    Query(query): Query<ListQuery>,
) -> ApiResult {
    let needle = clipped(query.q.as_deref().unwrap_or_default(), MAX_QUERY_CHARS).to_lowercase();
    let mut stored = conversations::all(&state.db).await.map_err(internal)?;
    if stored.is_empty() {
        return Ok(Json(
            json!({"conversations": [], "limit": MAX_CONVERSATIONS}),
        ));
    }
    let key = require_master_key(&state)?;
    stored.sort_by(|a, b| (b.pinned, b.updated_ms).cmp(&(a.pinned, a.updated_ms)));
    let rows = tokio::task::spawn_blocking(move || {
        let mut rows = Vec::new();
        for item in &stored {
            let title = unseal(&key, &item.id, "title", &item.title)?;
            let matches = needle.is_empty()
                || title.to_lowercase().contains(&needle)
                || messages_of(&key, item)?
                    .iter()
                    .any(|message| message.text.to_lowercase().contains(&needle));
            if matches {
                rows.push(summary(item, &title));
            }
        }
        Ok::<_, ApiError>(rows)
    })
    .await
    .map_err(internal)??;
    Ok(Json(
        json!({"conversations": rows, "limit": MAX_CONVERSATIONS}),
    ))
}

pub(crate) async fn get_conversation(
    State(state): State<AdminRuntime>,
    Path(id): Path<String>,
) -> ApiResult {
    let stored = conversations::load(&state.db, &id)
        .await
        .map_err(internal)?
        .ok_or_else(not_found)?;
    let key = require_master_key(&state)?;
    let title = unseal(&key, &stored.id, "title", &stored.title)?;
    let mut body = summary(&stored, &title);
    body["messages"] = json!(messages_of(&key, &stored)?);
    Ok(Json(body))
}

fn not_found() -> ApiError {
    fail(StatusCode::NOT_FOUND, "Conversation not found.")
}

async fn write(
    state: &AdminRuntime,
    id: String,
    input: ConversationInput,
    create: bool,
) -> ApiResult {
    let key = require_master_key(state)?;
    let title = checked_title(&input.title)?;
    let stored = StoredConversation {
        title: seal(&key, &id, "title", &title)?,
        transcript: seal(&key, &id, "transcript", &transcript(&input.messages)?)?,
        model_label: clipped(&input.model_label, MAX_LABEL_CHARS),
        pinned: false,
        updated_ms: crate::support::clock::unix_millis(),
        id: id.clone(),
    };
    match conversations::save(&state.db, stored, create)
        .await
        .map_err(internal)?
    {
        SaveOutcome::Saved => Ok(Json(json!({"id": id}))),
        SaveOutcome::Missing => Err(not_found()),
        SaveOutcome::Full => Err(fail(
            StatusCode::CONFLICT,
            "The saved conversation limit is reached. Delete some first.",
        )),
    }
}

pub(crate) async fn create_conversation(
    State(state): State<AdminRuntime>,
    Json(input): Json<ConversationInput>,
) -> ApiResult {
    write(&state, uuid::Uuid::new_v4().to_string(), input, true).await
}

pub(crate) async fn replace_conversation(
    State(state): State<AdminRuntime>,
    Path(id): Path<String>,
    Json(input): Json<ConversationInput>,
) -> ApiResult {
    write(&state, id, input, false).await
}

pub(crate) async fn patch_conversation(
    State(state): State<AdminRuntime>,
    Path(id): Path<String>,
    Json(patch): Json<ConversationPatch>,
) -> ApiResult {
    let title = match patch.title.as_deref() {
        Some(title) => {
            let key = require_master_key(&state)?;
            Some(seal(&key, &id, "title", &checked_title(title)?)?)
        }
        None => None,
    };
    if !conversations::update(&state.db, &id, title, patch.pinned)
        .await
        .map_err(internal)?
    {
        return Err(not_found());
    }
    Ok(Json(json!({"ok": true})))
}

pub(crate) async fn delete_conversation(
    State(state): State<AdminRuntime>,
    Path(id): Path<String>,
) -> ApiResult {
    if !conversations::delete(&state.db, &id)
        .await
        .map_err(internal)?
    {
        return Err(not_found());
    }
    Ok(Json(json!({"ok": true})))
}

pub(crate) async fn delete_all_conversations(State(state): State<AdminRuntime>) -> ApiResult {
    conversations::delete_all(&state.db)
        .await
        .map_err(internal)?;
    Ok(Json(json!({"ok": true})))
}

#[cfg(test)]
mod tests;
