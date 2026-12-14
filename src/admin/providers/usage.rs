use super::keys::{
    ProviderKeyPageQuery, credential_type_for_record, decode_provider_key_cursor,
    encode_provider_key_cursor, usage_budget,
};
use super::usage_fetch::{
    cached_usage_view, provider_api_key_usage_for_key, provider_local_meter_for_key,
    provider_usage_for_key,
};
use super::{DEFAULT_PROVIDER_KEY_PAGE_SIZE, provider_api_key_order_position};
use crate::admin::{ApiResult, fail, internal};
use crate::infra::db::stores::{ProviderKeyStoreMut, ProviderReadStore, ProviderStore};
use crate::infra::storage::Record;
use crate::provider_adapters;
use crate::state::AppState;
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use futures_util::stream::{self, StreamExt};
use serde::Serialize;
use serde_json::{Value, json};

/// One provider API key rendered with whatever usage the adapter could report.
#[derive(Debug, Serialize)]
pub(crate) struct ProviderUsageAccountView {
    pub(super) key_id: String,
    pub(super) name: String,
    pub(super) status: &'static str,
    pub(super) snapshot: Option<Value>,
    pub(super) provider_quota: Value,
    pub(super) local_meter: Option<Value>,
    pub(super) fetched_at_ms: Option<i64>,
    pub(super) message: Option<String>,
}

/// Key metadata the usage readers need, without decrypting the credential.
pub(crate) struct ProviderUsageKey {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) credential_type: &'static str,
    pub(super) encrypted_secret: Option<Vec<u8>>,
    pub(super) usage_budget_5h_micros: Option<i64>,
    pub(super) usage_budget_7d_micros: Option<i64>,
    pub(super) usage_budget_30d_micros: Option<i64>,
    pub(super) enabled: bool,
    pub(super) invalid: bool,
}

pub(crate) async fn provider_usage(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
    Query(query): Query<ProviderKeyPageQuery>,
) -> ApiResult {
    provider_usage_response(state, gates, id, query.cursor.as_deref(), false).await
}

pub(crate) async fn refresh_provider_usage(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
    Query(query): Query<ProviderKeyPageQuery>,
) -> ApiResult {
    provider_usage_response(state, gates, id, query.cursor.as_deref(), true).await
}

async fn provider_usage_response(
    state: crate::state::AdminRuntime,
    gates: crate::state::GatewayGates,
    provider_id: String,
    cursor_value: Option<&str>,
    force: bool,
) -> ApiResult {
    let cursor = cursor_value.map(decode_provider_key_cursor).transpose()?;
    let provider_id_owned = provider_id.clone();
    let after = cursor
        .as_ref()
        .map(|position| crate::infra::db::provider_api_key_order_key(&provider_id, position))
        .transpose()
        .map_err(internal)?;
    let (adapter_id, base_url, rows) = state
        .db
        .read(move |transaction| {
            let Some(provider) = transaction.provider_record(&provider_id_owned)? else {
                return Ok((None, None, Vec::new()));
            };
            let adapter_id = provider.text("adapter_id")?.to_owned();
            let base_url = provider.text("base_url")?.to_owned();
            let ids = transaction.provider_key_ids_after(
                &provider_id_owned,
                after.as_deref(),
                DEFAULT_PROVIDER_KEY_PAGE_SIZE.saturating_add(1),
            )?;
            let mut rows = Vec::with_capacity(ids.len());
            for (_, id) in ids {
                if let Some(record) = transaction.provider_api_key(&id)? {
                    rows.push(record);
                }
            }
            Ok((Some(adapter_id), Some(base_url), rows))
        })
        .await
        .map_err(internal)?;
    let adapter_id = adapter_id.ok_or_else(|| fail(StatusCode::NOT_FOUND, "provider not found"))?;
    let base_url = base_url.ok_or_else(|| fail(StatusCode::NOT_FOUND, "provider not found"))?;
    if !provider_adapters::capabilities(&adapter_id).is_some_and(|capabilities| {
        capabilities.usage_limits || capabilities.api_key_usage || capabilities.local_usage_meter
    }) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "this provider adapter does not expose usage data",
        ));
    }
    let supports_api_key_usage = provider_adapters::capabilities(&adapter_id)
        .is_some_and(|capabilities| capabilities.api_key_usage);

    let has_more = rows.len() > DEFAULT_PROVIDER_KEY_PAGE_SIZE;
    let page_rows = rows
        .into_iter()
        .take(DEFAULT_PROVIDER_KEY_PAGE_SIZE)
        .collect::<Vec<_>>();
    let next_cursor = if has_more {
        page_rows
            .last()
            .map(|row| {
                Ok::<String, (StatusCode, Json<Value>)>(encode_provider_key_cursor(
                    &provider_api_key_order_position(row).map_err(internal)?,
                ))
            })
            .transpose()?
    } else {
        None
    };
    let keys = page_rows
        .into_iter()
        .map(|row| {
            let credential_type =
                credential_type_for_record(&row, Some(&adapter_id)).map_err(internal)?;
            Ok(ProviderUsageKey {
                id: row.text("id").map_err(internal)?.to_owned(),
                name: row.text("name").map_err(internal)?.to_owned(),
                credential_type,
                encrypted_secret: (supports_api_key_usage && credential_type == "api_key")
                    .then(|| row.bytes("secret").map(|value| value.to_vec()))
                    .transpose()
                    .map_err(internal)?,
                usage_budget_5h_micros: usage_budget(&row, "usage_budget_5h_micros")
                    .map_err(internal)?,
                usage_budget_7d_micros: usage_budget(&row, "usage_budget_7d_micros")
                    .map_err(internal)?,
                usage_budget_30d_micros: usage_budget(&row, "usage_budget_30d_micros")
                    .map_err(internal)?,
                enabled: row.boolean("enabled").map_err(internal)?,
                invalid: row.boolean("invalid").map_err(internal)?,
            })
        })
        .collect::<Result<Vec<_>, (StatusCode, Json<Value>)>>()?;

    let accounts = stream::iter(keys.into_iter().map(|key| {
        let state = state.clone();
        let gates = gates.clone();
        let adapter_id = adapter_id.clone();
        let base_url = base_url.clone();
        async move {
            let mut key = key;
            // Three distinct states reach here: a loaded encrypted secret,
            // an API-key row whose secret field is present but empty/corrupt
            // (loaded as None above by the list reader), and an OAuth row
            // whose secret is deliberately never loaded. Only the first may
            // call the API-key usage path; the other two must not be
            // conflated into an empty-secret decrypt attempt.
            let encrypted_secret = key.encrypted_secret.take().unwrap_or_default();
            if supports_api_key_usage
                && key.credential_type == "api_key"
                && encrypted_secret.is_empty()
            {
                return cached_usage_view(
                    &state,
                    &gates,
                    key,
                    "unavailable",
                    Some("This provider key has no stored credential to check.".to_owned()),
                )
                .await;
            }
            if supports_api_key_usage && key.credential_type == "api_key" {
                provider_api_key_usage_for_key(
                    &state,
                    &gates,
                    &adapter_id,
                    &base_url,
                    encrypted_secret,
                    key,
                    force,
                )
                .await
            } else {
                provider_usage_for_key(&state, &gates, &adapter_id, key, force).await
            }
        }
    }))
    .buffer_unordered(4)
    .collect::<Vec<_>>()
    .await;
    Ok(Json(json!({"accounts":accounts,"next_cursor":next_cursor})))
}

pub(crate) async fn provider_key_usage(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path((provider_id, key_id)): Path<(String, String)>,
) -> ApiResult {
    provider_key_usage_response(state, gates, provider_id, key_id, false).await
}

pub(crate) async fn refresh_provider_key_usage(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path((provider_id, key_id)): Path<(String, String)>,
) -> ApiResult {
    provider_key_usage_response(state, gates, provider_id, key_id, true).await
}

pub(super) async fn provider_key_usage_response(
    state: crate::state::AdminRuntime,
    gates: crate::state::GatewayGates,
    provider_id: String,
    key_id: String,
    force: bool,
) -> ApiResult {
    let provider_id_for_read = provider_id.clone();
    let key_id_for_read = key_id.clone();
    let result = state
        .db
        .read(move |transaction| {
            let Some(provider) = transaction.provider_record(&provider_id_for_read)? else {
                return Ok(None);
            };
            let Some(key) = transaction.provider_api_key(&key_id_for_read)? else {
                return Ok(None);
            };
            if key.text("provider_id")? != provider_id_for_read {
                return Ok(None);
            }
            Ok(Some((provider, key)))
        })
        .await
        .map_err(internal)?
        .ok_or_else(|| fail(StatusCode::NOT_FOUND, "provider API key not found"))?;
    let (provider, row) = result;
    let adapter_id = provider.text("adapter_id").map_err(internal)?.to_owned();
    if !provider_adapters::capabilities(&adapter_id)
        .is_some_and(|capabilities| capabilities.api_key_usage || capabilities.local_usage_meter)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "this provider adapter does not expose API-key usage data",
        ));
    }
    let base_url = provider.text("base_url").map_err(internal)?.to_owned();
    let mut key = ProviderUsageKey {
        id: row.text("id").map_err(internal)?.to_owned(),
        name: row.text("name").map_err(internal)?.to_owned(),
        credential_type: credential_type_for_record(&row, Some(&adapter_id)).map_err(internal)?,
        encrypted_secret: None,
        usage_budget_5h_micros: usage_budget(&row, "usage_budget_5h_micros").map_err(internal)?,
        usage_budget_7d_micros: usage_budget(&row, "usage_budget_7d_micros").map_err(internal)?,
        usage_budget_30d_micros: usage_budget(&row, "usage_budget_30d_micros").map_err(internal)?,
        enabled: row.boolean("enabled").map_err(internal)?,
        invalid: row.boolean("invalid").map_err(internal)?,
    };
    // OAuth credentials carry no API-key secret (the field is Null/absent);
    // reading it with bytes() here failed the whole request with a 500
    // instead of taking the OAuth usage path. Route by credential type,
    // exactly like the list reader, and distinguish a missing/empty stored
    // secret from a decrypt failure in the message.
    if key.credential_type != "api_key" {
        return Ok(Json(json!({
            "account": provider_usage_for_key(&state, &gates, &adapter_id, key, force).await
        })));
    }
    if provider_adapters::capabilities(&adapter_id)
        .is_some_and(|capabilities| capabilities.local_usage_meter)
    {
        return Ok(Json(json!({
            "account": provider_local_meter_for_key(&state, &gates, key).await
        })));
    }
    let encrypted_secret = match row.optional_bytes("secret").map_err(internal)? {
        Some(stored) if !stored.is_empty() => stored.to_vec(),
        _ => {
            return Ok(Json(json!({
                "account": cached_usage_view(
                    &state, &gates,
                    key,
                    "unavailable",
                    Some("This provider key has no stored credential to check.".to_owned()),
                )
                .await
            })));
        }
    };
    key.encrypted_secret = Some(encrypted_secret.clone());
    Ok(Json(json!({
        "account": provider_api_key_usage_for_key(
                    &state, &gates,
            &adapter_id,
            &base_url,
            encrypted_secret,
            key,
            force,
        )
        .await
    })))
}
