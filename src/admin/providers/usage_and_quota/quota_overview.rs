//! Cross-provider quota overview: one page of providers with the quota state
//! the usage cache holds for each, including reset times. It reads stored
//! provider rows and the in-memory cache only, and never calls upstream.

use super::super::provider_is_deleting;
use crate::admin::{ApiResult, internal};
use crate::infra::db::stores::ProviderReadStore;
use crate::provider_adapters;
use crate::state::{AdminRuntime, GatewayGates, ProviderQuotaSummary};
use axum::{
    Json,
    extract::{Query, State},
};
use serde::Deserialize;
use serde_json::{Value, json};

const PROVIDER_QUOTA_PAGE_SIZE: usize = 50;

#[derive(Deserialize)]
pub(crate) struct ProviderQuotaQuery {
    pub(in crate::admin::providers) cursor: Option<String>,
}

struct ProviderQuotaRow {
    id: String,
    name: String,
    adapter_id: String,
}

pub(crate) async fn provider_quota_overview(
    State(state): State<AdminRuntime>,
    State(gates): State<GatewayGates>,
    Query(query): Query<ProviderQuotaQuery>,
) -> ApiResult {
    let cursor = query.cursor;
    let (rows, next_cursor) = state
        .db
        .read(move |transaction| {
            let scanned =
                transaction.all_providers_after(cursor.as_deref(), PROVIDER_QUOTA_PAGE_SIZE + 1)?;
            let has_more = scanned.len() > PROVIDER_QUOTA_PAGE_SIZE;
            let mut rows = Vec::with_capacity(scanned.len().min(PROVIDER_QUOTA_PAGE_SIZE));
            let mut last_scanned_id = None;
            for (_, record) in scanned.into_iter().take(PROVIDER_QUOTA_PAGE_SIZE) {
                let id = record.text("id")?.to_owned();
                last_scanned_id = Some(id.clone());
                if provider_is_deleting(&record)? {
                    continue;
                }
                rows.push(ProviderQuotaRow {
                    id,
                    name: record.text("name")?.to_owned(),
                    adapter_id: record.text("adapter_id")?.to_owned(),
                });
            }
            let next_cursor = if has_more { last_scanned_id } else { None };
            Ok((rows, next_cursor))
        })
        .await
        .map_err(internal)?;
    let provider_ids: Vec<String> = rows.iter().map(|row| row.id.clone()).collect();
    let summaries = gates
        .providers
        .quota_summaries(&provider_ids, crate::support::clock::unix_seconds())
        .await;
    let providers: Vec<Value> = rows
        .iter()
        .map(|row| provider_quota_json(row, summaries.get(&row.id)))
        .collect();
    Ok(Json(
        json!({"providers": providers, "next_cursor": next_cursor}),
    ))
}

/// `unsupported` when the adapter reports no usage at all, `unknown` when no
/// fresh snapshot is cached, and `known` otherwise.
fn provider_quota_json(row: &ProviderQuotaRow, summary: Option<&ProviderQuotaSummary>) -> Value {
    let supported = provider_adapters::capabilities(&row.adapter_id).is_some_and(|capabilities| {
        capabilities.usage_limits || capabilities.api_key_usage || capabilities.local_usage_meter
    });
    let status = match (supported, summary.is_some()) {
        (false, _) => "unsupported",
        (true, false) => "unknown",
        (true, true) => "known",
    };
    let summary = summary.cloned().unwrap_or_default();
    json!({
        "provider_id": row.id,
        "name": row.name,
        "adapter_id": row.adapter_id,
        "status": status,
        "known_keys": summary.known_keys,
        "limit_reached_keys": summary.limit_reached_keys,
        "best_headroom_percent": summary.best_headroom_percent,
        "next_reset_at": summary.next_reset_at,
        "fetched_at_ms": summary.fetched_at_ms,
    })
}
