//! Combo list and the provider options its editor offers.

use super::*;
use crate::infra::db::route_plan::QuotaRules;

pub(in crate::admin) async fn list_combos(
    State(state): State<crate::state::AdminRuntime>,
    Query(query): Query<ComboListQuery>,
) -> ApiResult {
    list_items(&state, true, query).await
}

pub(in crate::admin) async fn list_provider_options(
    State(state): State<crate::state::AdminRuntime>,
    Query(query): Query<ComboProviderOptionsQuery>,
) -> ApiResult {
    if query
        .cursor
        .as_deref()
        .is_some_and(|cursor| cursor.len() > MAX_COMBO_PROVIDER_CURSOR_BYTES)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider cursor must not exceed 256 bytes",
        ));
    }
    let cursor = query.cursor;
    let (providers, next_cursor) = state
        .db
        .read(move |transaction| {
            let rows = transaction
                .all_providers_after(cursor.as_deref(), COMBO_PROVIDER_OPTIONS_PAGE_SIZE + 1)?;
            let has_more = rows.len() > COMBO_PROVIDER_OPTIONS_PAGE_SIZE;
            let scanned_last_id = rows
                .get(COMBO_PROVIDER_OPTIONS_PAGE_SIZE.saturating_sub(1))
                .and_then(|(_, record)| {
                    record.optional_text("id").ok().flatten().map(str::to_owned)
                });
            let mut providers =
                Vec::with_capacity(rows.len().min(COMBO_PROVIDER_OPTIONS_PAGE_SIZE));
            for (_, record) in rows.into_iter().take(COMBO_PROVIDER_OPTIONS_PAGE_SIZE) {
                if super::providers::provider_is_deleting(&record)? {
                    continue;
                }
                providers.push(ComboProviderOption {
                    id: record.text("id")?.to_owned(),
                    name: record.text("name")?.to_owned(),
                    adapter_id: record.text("adapter_id")?.to_owned(),
                    supported_upstream_protocols:
                        crate::provider_adapters::supported_upstream_protocols(
                            record.text("adapter_id")?,
                        )
                        .to_vec(),
                    enabled: record.boolean("enabled")?,
                });
            }
            let next_cursor = if has_more { scanned_last_id } else { None };
            Ok((providers, next_cursor))
        })
        .await
        .map_err(internal)?;
    Ok(Json(
        json!({"providers":providers,"next_cursor":next_cursor}),
    ))
}

async fn list_items(
    state: &crate::state::AdminRuntime,
    combos: bool,
    query: ComboListQuery,
) -> ApiResult {
    let page_limit = query.limit.unwrap_or(200).clamp(1, 1_000);
    let cursor = query.cursor.clone();
    let (items, next_cursor, skipped_ids) = state
        .db
        .read(move |transaction| {
            let routes = transaction.route_name_index_after(cursor.as_deref(), page_limit + 1)?;
            let has_more = routes.len() > page_limit;
            let page_routes: Vec<_> = routes.into_iter().take(page_limit).collect();
            let next_cursor = if has_more { page_routes.last().map(|(_, id)| id.clone()) } else { None };
            let mut items = Vec::with_capacity(page_routes.len());
            let mut skipped_ids: Vec<String> = Vec::new();
            for (_, id) in page_routes {
                let route_id = id.clone();
                let parsed = (|| -> Result<ComboView, StorageError> {
                    let _ = &id;
                    let record = transaction.route_record(&route_id)?.ok_or_else(|| StorageError::Invalid("route name index points to a missing route".to_owned()))?;

                let target_records = transaction.route_targets(&id, MAX_ROUTE_TARGETS_PAGE)?;
                let mut targets = Vec::with_capacity(target_records.len());
                for (_, target) in target_records {
                    targets.push(ComboTargetInput {
                        provider_id: target
                            .optional_text("provider_id")?
                            .unwrap_or_default()
                            .to_owned(),
                        model: target
                            .optional_text("model")?
                            .unwrap_or_default()
                            .to_owned(),
                        combo_id: target.optional_text("combo_id")?.map(str::to_owned),
                        protocol: target.optional_text("protocol")?.map(str::to_owned),
                        priority: u32::try_from(target.integer("priority")?).map_err(|_| {
                            StorageError::Invalid("route target priority is invalid".to_owned())
                        })?,
                        enabled: target.boolean("enabled")?,
                        weight: target
                            .optional_integer("weight")?
                            .map(u32::try_from)
                            .transpose()
                            .map_err(|_| {
                                StorageError::Invalid("route target weight is invalid".to_owned())
                            })?,
                    });
                }
                let protocols: Vec<String> =
                    serde_json::from_str(record.text("accepted_protocols")?)
                        .map_err(|error| StorageError::Codec(error.to_string()))?;
                let rules = QuotaRules::from_record(&record)?;
                Ok(ComboView {
                    id: route_id.clone(),
                    name: record.text("name")?.to_owned(),
                    description: record.optional_text("description")?.map(str::to_owned),
                    created_at: record.optional_text("created_at")?.map(str::to_owned),
                    strategy: record.text("strategy")?.to_owned(),
                    accepted_protocols: protocols,
                    enabled: record.boolean("enabled")?,
                    retry_until_success: stored_retry_until_success(&record)?,
                    quota_reserve_percent: rules.reserve_percent,
                    quota_avoid_percent: rules.avoid_percent,
                    quota_prefer_reset: rules.prefer_reset,
                    updated_at: record
                        .optional_text("updated_at")?
                        .unwrap_or_default()
                        .to_owned(),
                    targets,
                }) })();
                match parsed { Ok(view) => items.push(view), Err(error) => { tracing::warn!(%error, route_id = %route_id, "skipping corrupt combo record in list"); skipped_ids.push(route_id.clone()); } }
            }
            Ok((items, next_cursor, skipped_ids))
        })
        .await
        .map_err(internal)?;
    let mut response = serde_json::Map::new();
    response.insert(
        if combos { "combos" } else { "routes" }.to_owned(),
        json!(items),
    );
    response.insert(
        "next_cursor".to_owned(),
        next_cursor.map(Value::String).unwrap_or(Value::Null),
    );
    response.insert("skipped_ids".to_owned(), json!(skipped_ids));
    Ok(Json(Value::Object(response)))
}

pub(super) fn stored_retry_until_success(record: &Record) -> Result<bool, StorageError> {
    record.route_retry_until_success()
}
