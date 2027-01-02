use super::super::keys::{
    ProviderKeyPageQuery, credential_type_for_record, decode_provider_key_cursor,
    encode_provider_key_cursor, usage_budget,
};
use super::super::usage_fetch::{
    cached_usage_view, provider_api_key_usage_for_key, provider_local_meter_for_key,
    provider_usage_for_key,
};
use super::super::{DEFAULT_PROVIDER_KEY_PAGE_SIZE, provider_api_key_order_position};
use crate::admin::{ApiResult, fail, internal};
use crate::infra::db::stores::ProviderReadStore;
use crate::infra::storage::Record;
use crate::provider_adapters;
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
    pub(in crate::admin::providers) key_id: String,
    pub(in crate::admin::providers) name: String,
    pub(in crate::admin::providers) status: &'static str,
    pub(in crate::admin::providers) snapshot: Option<Value>,
    pub(in crate::admin::providers) provider_quota: Value,
    pub(in crate::admin::providers) local_meter: Option<Value>,
    pub(in crate::admin::providers) fetched_at_ms: Option<i64>,
    pub(in crate::admin::providers) message: Option<String>,
}

/// Key metadata the usage readers need, without decrypting the credential.
pub(crate) struct ProviderUsageKey {
    pub(in crate::admin::providers) provider_id: String,
    pub(in crate::admin::providers) id: String,
    pub(in crate::admin::providers) name: String,
    pub(in crate::admin::providers) credential_type: &'static str,
    pub(in crate::admin::providers) encrypted_secret: Option<Vec<u8>>,
    pub(in crate::admin::providers) usage_budget_5h_micros: Option<i64>,
    pub(in crate::admin::providers) usage_budget_7d_micros: Option<i64>,
    pub(in crate::admin::providers) usage_budget_30d_micros: Option<i64>,
    pub(in crate::admin::providers) enabled: bool,
    pub(in crate::admin::providers) invalid: bool,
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
    let after = cursor
        .as_ref()
        .map(|position| crate::infra::db::provider_api_key_order_key(&provider_id, position))
        .transpose()
        .map_err(internal)?;
    let page = read_provider_key_page(
        &state,
        &provider_id,
        after,
        DEFAULT_PROVIDER_KEY_PAGE_SIZE.saturating_add(1),
    )
    .await?
    .ok_or_else(|| fail(StatusCode::NOT_FOUND, "provider not found"))?;
    let capabilities = provider_adapters::capabilities(&page.adapter_id);
    if !capabilities.is_some_and(|capabilities| {
        capabilities.usage_limits || capabilities.api_key_usage || capabilities.local_usage_meter
    }) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "this provider adapter does not expose usage data",
        ));
    }
    let supports_api_key_usage =
        capabilities.is_some_and(|capabilities| capabilities.api_key_usage);

    let has_more = page.rows.len() > DEFAULT_PROVIDER_KEY_PAGE_SIZE;
    let page_rows = page
        .rows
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
        .iter()
        .map(|row| usage_key_from_row(&provider_id, &page.adapter_id, supports_api_key_usage, row))
        .collect::<Result<Vec<_>, (StatusCode, Json<Value>)>>()?;

    let accounts = stream::iter(keys.into_iter().map(|key| {
        let state = state.clone();
        let gates = gates.clone();
        let adapter_id = page.adapter_id.clone();
        let base_url = page.base_url.clone();
        async move {
            account_view_for_key(
                &state,
                &gates,
                &adapter_id,
                &base_url,
                supports_api_key_usage,
                key,
                force,
            )
            .await
        }
    }))
    .buffer_unordered(4)
    .collect::<Vec<_>>()
    .await;
    Ok(Json(json!({"accounts":accounts,"next_cursor":next_cursor})))
}

/// One page of a provider's API-key rows, read in a single transaction.
/// `None` means the provider does not exist.
pub(in crate::admin::providers) struct ProviderKeyPage {
    pub(in crate::admin::providers) adapter_id: String,
    pub(in crate::admin::providers) base_url: String,
    pub(in crate::admin::providers) rows: Vec<Record>,
}

pub(in crate::admin::providers) async fn read_provider_key_page(
    state: &crate::state::AdminRuntime,
    provider_id: &str,
    after: Option<String>,
    limit: usize,
) -> Result<Option<ProviderKeyPage>, (StatusCode, Json<Value>)> {
    let provider_id = provider_id.to_owned();
    state
        .db
        .read(move |transaction| {
            let Some(provider) = transaction.provider_record(&provider_id)? else {
                return Ok(None);
            };
            let adapter_id = provider.text("adapter_id")?.to_owned();
            let base_url = provider.text("base_url")?.to_owned();
            let ids = transaction.provider_key_ids_after(&provider_id, after.as_deref(), limit)?;
            let mut rows = Vec::with_capacity(ids.len());
            for (_, id) in ids {
                if let Some(record) = transaction.provider_api_key(&id)? {
                    rows.push(record);
                }
            }
            Ok(Some(ProviderKeyPage {
                adapter_id,
                base_url,
                rows,
            }))
        })
        .await
        .map_err(internal)
}

/// Key metadata from a stored row. The encrypted secret is loaded only for
/// API-key rows of adapters that can query usage with the key.
pub(in crate::admin::providers) fn usage_key_from_row(
    provider_id: &str,
    adapter_id: &str,
    supports_api_key_usage: bool,
    row: &Record,
) -> Result<ProviderUsageKey, (StatusCode, Json<Value>)> {
    let credential_type = credential_type_for_record(row, Some(adapter_id)).map_err(internal)?;
    Ok(ProviderUsageKey {
        provider_id: provider_id.to_owned(),
        id: row.text("id").map_err(internal)?.to_owned(),
        name: row.text("name").map_err(internal)?.to_owned(),
        credential_type,
        encrypted_secret: (supports_api_key_usage && credential_type == "api_key")
            .then(|| row.bytes("secret").map(|value| value.to_vec()))
            .transpose()
            .map_err(internal)?,
        usage_budget_5h_micros: usage_budget(row, "usage_budget_5h_micros").map_err(internal)?,
        usage_budget_7d_micros: usage_budget(row, "usage_budget_7d_micros").map_err(internal)?,
        usage_budget_30d_micros: usage_budget(row, "usage_budget_30d_micros").map_err(internal)?,
        enabled: row.boolean("enabled").map_err(internal)?,
        invalid: row.boolean("invalid").map_err(internal)?,
    })
}

/// One key's usage through the adapter's own reader. The endpoint and the
/// background refresher both go through here, so they cannot diverge.
pub(in crate::admin::providers) async fn account_view_for_key(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    adapter_id: &str,
    base_url: &str,
    supports_api_key_usage: bool,
    mut key: ProviderUsageKey,
    force: bool,
) -> ProviderUsageAccountView {
    // Three distinct states reach here: a loaded encrypted secret,
    // an API-key row whose secret field is present but empty/corrupt
    // (loaded as None above by the list reader), and an OAuth row
    // whose secret is deliberately never loaded. Only the first may
    // call the API-key usage path; the other two must not be
    // conflated into an empty-secret decrypt attempt.
    let encrypted_secret = key.encrypted_secret.take().unwrap_or_default();
    if supports_api_key_usage && key.credential_type == "api_key" && encrypted_secret.is_empty() {
        return cached_usage_view(
            gates,
            key,
            "unavailable",
            Some("This provider key has no stored credential to check.".to_owned()),
        )
        .await;
    }
    if supports_api_key_usage && key.credential_type == "api_key" {
        provider_api_key_usage_for_key(
            state,
            gates,
            adapter_id,
            base_url,
            encrypted_secret,
            key,
            force,
        )
        .await
    } else {
        provider_usage_for_key(state, gates, adapter_id, key, force).await
    }
}

#[derive(serde::Deserialize, Default)]
pub(crate) struct QuotaHistoryQuery {
    hours: Option<i64>,
}

/// The saved quota readings of one key, oldest first.
pub(crate) async fn provider_key_quota_history(
    State(state): State<crate::state::AdminRuntime>,
    Path((provider_id, key_id)): Path<(String, String)>,
    Query(query): Query<QuotaHistoryQuery>,
) -> ApiResult {
    let max_hours = crate::infra::db::quota_history::RETENTION_MINUTES / 60;
    let hours = query.hours.unwrap_or(7 * 24);
    if !(1..=max_hours).contains(&hours) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            format!("Quota history covers 1 to {max_hours} hours."),
        ));
    }
    let key_id_for_read = key_id.clone();
    let owned = state
        .db
        .read(move |transaction| {
            Ok(match transaction.provider_api_key(&key_id_for_read)? {
                Some(key) => key.text("provider_id")? == provider_id,
                None => false,
            })
        })
        .await
        .map_err(internal)?;
    if !owned {
        return Err(fail(StatusCode::NOT_FOUND, "Provider key not found."));
    }
    let since = crate::support::clock::unix_minutes() - hours * 60;
    let points = crate::infra::db::quota_history::load(&state.db, &key_id, since)
        .await
        .map_err(internal)?;
    Ok(Json(json!({ "key_id": key_id, "points": points })))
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

pub(in crate::admin::providers) async fn provider_key_usage_response(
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
        provider_id: provider_id.clone(),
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
            "account": provider_local_meter_for_key(&state, key).await
        })));
    }
    let encrypted_secret = match row.optional_bytes("secret").map_err(internal)? {
        Some(stored) if !stored.is_empty() => stored.to_vec(),
        _ => {
            return Ok(Json(json!({
                "account": cached_usage_view(
                    &gates,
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
