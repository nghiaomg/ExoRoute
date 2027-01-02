//! Proxy list, options and traffic reads.

use super::*;

pub(in crate::admin) async fn list_proxies(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
) -> ApiResult {
    let mut proxies = state.db.read(read_all_proxies).await.map_err(internal)?;
    let ids = proxies
        .iter()
        .map(|proxy| proxy.id.clone())
        .collect::<Vec<_>>();
    let checks = gates.proxy_check_snapshot(&ids).await;
    for proxy in &mut proxies {
        if let Some(summary) = checks.get(&proxy.id) {
            proxy.last_check = Some(ProxyLastCheck {
                checked_at: summary.checked_at,
                live_count: summary.live_count,
                die_count: summary.die_count,
                unavailable_count: summary.unavailable_count,
            });
        }
    }
    Ok(Json(json!({ "proxies": proxies })))
}

pub(in crate::admin) async fn proxy_traffic_stats(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
) -> ApiResult {
    let proxy_ids = state
        .db
        .read(|transaction| {
            let entries =
                transaction.proxies_page(None, MAX_PROXY_OPTIONS_SCAN.saturating_add(1))?;
            if entries.len() > MAX_PROXY_OPTIONS_SCAN {
                return Err(StorageError::Busy);
            }
            Ok(entries.into_iter().map(|(id, _)| id).collect::<Vec<_>>())
        })
        .await
        .map_err(internal)?;
    let (stats, truncated) = gates.proxy_traffic_snapshot(&proxy_ids).await;
    let data = proxy_ids
        .into_iter()
        .map(|id| {
            let totals = stats.get(&id).copied().unwrap_or_default();
            let average_bytes_per_second = if totals.elapsed_millis == 0 {
                None
            } else {
                Some(
                    (u128::from(totals.received_bytes) + u128::from(totals.sent_bytes))
                        .saturating_mul(1000)
                        .checked_div(u128::from(totals.elapsed_millis))
                        .unwrap_or_default()
                        .min(u128::from(u64::MAX)) as u64,
                )
            };
            json!({
                "proxy_id": id,
                "received_bytes": totals.received_bytes,
                "sent_bytes": totals.sent_bytes,
                "total_bytes": totals.received_bytes.saturating_add(totals.sent_bytes),
                "requests": totals.requests,
                "average_bytes_per_second": average_bytes_per_second,
            })
        })
        .collect::<Vec<_>>();
    Ok(Json(
        json!({"proxies": data, "scope": "since_startup", "truncated": truncated}),
    ))
}

pub(in crate::admin) async fn list_proxy_options(
    State(state): State<crate::state::AdminRuntime>,
    Query(query): Query<ProxyOptionsQuery>,
) -> ApiResult {
    if query
        .cursor
        .as_deref()
        .is_some_and(|cursor| cursor.len() > 128)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "proxy cursor must not exceed 128 bytes",
        ));
    }
    if query.q.as_deref().is_some_and(|q| q.len() > 128) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "proxy search must not exceed 128 bytes",
        ));
    }
    let cursor = query.cursor;
    let search = query
        .q
        .map(|q| q.trim().to_ascii_lowercase())
        .unwrap_or_default();
    let include_id = query.include_id;
    let search_active = !search.is_empty();
    let (options, next_cursor) = state
        .db
        .read(move |transaction| {
            let entries = transaction.proxies_page(cursor.as_deref(),
                MAX_PROXY_OPTIONS_SCAN + 1,
            )?;
            if entries.len() > MAX_PROXY_OPTIONS_SCAN {
                return Err(StorageError::Busy);
            }
            let mut options = Vec::with_capacity(PROXY_OPTIONS_PAGE_SIZE);
            let mut last_scanned: Option<String> = None;
            let mut has_more = false;
            for (id, record) in entries {
                let name = record.text("name")?.to_owned();
                let matches = search.is_empty()
                    || name.to_ascii_lowercase().contains(&search)
                    || id.to_ascii_lowercase().contains(&search);
                if matches && options.len() >= PROXY_OPTIONS_PAGE_SIZE {
                    has_more = true;
                    break;
                }
                last_scanned = Some(id.clone());
                if matches {
                    options.push(json!({"id": id, "name": name, "enabled": record.boolean("enabled")?}));
                }
            }
            let next_cursor = if has_more && !search_active { last_scanned } else { None };
            if let Some(include_id) = include_id.as_deref()
                && !options.iter().any(|option| option["id"] == include_id)
                && let Some(record) = transaction.proxy_record(include_id)?
            {
                options.push(json!({"id": include_id, "name": record.text("name")?, "enabled": record.boolean("enabled")?}));
            }
            Ok((options, next_cursor))
        })
        .await
        .map_err(internal)?;
    Ok(Json(
        json!({ "proxies": options, "next_cursor": next_cursor }),
    ))
}

/// Rebuilds every proxy with its endpoint list in name order.
fn read_all_proxies(
    transaction: &crate::infra::storage::ReadTxn<'_, '_>,
) -> Result<Vec<ProxyView>, StorageError> {
    let entries = transaction.proxies_page(None, MAX_PROXY_OPTIONS_SCAN.saturating_add(1))?;
    if entries.len() > MAX_PROXY_OPTIONS_SCAN {
        return Err(StorageError::Busy);
    }
    let mut proxies = Vec::with_capacity(entries.len());
    for (id, _record) in entries {
        let Some(record) = transaction.proxy_record(&id)? else {
            return Err(StorageError::Invalid(
                "proxy name index points to a missing proxy".to_owned(),
            ));
        };
        let endpoint_records = transaction.proxy_endpoints_page(&id, MAX_PROXY_ENDPOINTS_PAGE)?;
        let mut endpoints = Vec::with_capacity(endpoint_records.len());
        for (_, endpoint) in endpoint_records {
            endpoints.push(ProxyEndpointInput {
                endpoint_id: endpoint.text("endpoint_id")?.to_owned(),
                url: endpoint.optional_text("url")?.map(str::to_owned),
                ref_proxy_id: endpoint.optional_text("ref_proxy_id")?.map(str::to_owned),
                username: endpoint.optional_text("username")?.map(str::to_owned),
                // The stored value is ciphertext: only its presence is exposed.
                secret: None,
                secret_ciphertext: None,
                has_secret: endpoint.optional_bytes("secret")?.is_some(),
                label: endpoint.optional_text("label")?.map(str::to_owned),
                priority: u32::try_from(endpoint.integer("priority")?).map_err(|_| {
                    StorageError::Invalid("proxy endpoint priority is invalid".to_owned())
                })?,
                enabled: endpoint.boolean("enabled")?,
            });
        }
        let provider_count = transaction.proxy_provider_count(&id, MAX_PROXY_ENDPOINTS_PAGE)?;
        proxies.push(ProxyView {
            id,
            name: record.text("name")?.to_owned(),
            strategy: record.text("strategy")?.to_owned(),
            enabled: record.boolean("enabled")?,
            created_at: record.text("created_at")?.to_owned(),
            updated_at: record.text("updated_at")?.to_owned(),
            endpoints,
            provider_count,
            last_check: None,
        });
    }
    Ok(proxies)
}
