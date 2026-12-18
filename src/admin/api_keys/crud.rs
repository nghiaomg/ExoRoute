pub(crate) use super::key_portal::api_key_spent_cost;
use super::key_portal::{api_key_spent_cost_cached, parse_rfc3339_epoch};
use super::*;
use crate::infra::db::proxies::{MetaCounterStore, bump_meta_counter, drop_meta_counter};
use crate::infra::db::stores::{API_KEY_COUNT, ENABLED_API_KEY_COUNT};
use crate::infra::storage::{Field, Record, Table};
use crate::security::api_key_scope::ApiKeyScope;

use super::list::*;
use axum::extract::Extension;

/// Wraps a JSON payload that carries a one-time secret so no intermediary
/// cache can store it. Applied to every create/rotate response; the key
/// portal session helpers already set the same header on their side.
pub(crate) fn no_store_json(value: Value) -> Response {
    let mut response = Json(value).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/// Consumes the one-use `api_key_management` step-up proof. Called first
/// in every sensitive lifecycle handler so a leaked access token alone
/// cannot mint, rotate, widen, or delete gateway credentials.
async fn require_api_key_step_up(
    state: &crate::state::AdminRuntime,
    headers: &HeaderMap,
    context: Option<&crate::state::AdminRequestContext>,
) -> Result<(), (StatusCode, Json<Value>)> {
    super::super::sessions::require_step_up(
        state,
        headers,
        context,
        crate::state::AdminStepUpScope::ApiKeyManagement,
    )
    .await
}

fn audit_family(context: Option<&crate::state::AdminRequestContext>) -> Option<&str> {
    context.map(|c| c.family_id.as_str())
}

pub(crate) async fn create_api_key(
    State(state): State<crate::state::AdminRuntime>,
    State(_telemetry): State<crate::infra::telemetry::Telemetry>,
    context: Option<Extension<crate::state::AdminRequestContext>>,
    headers: HeaderMap,
    Json(input): Json<ApiKeyInput>,
) -> Result<Response, (StatusCode, Json<Value>)> {
    require_api_key_step_up(&state, &headers, context.as_ref().map(|c| &c.0)).await?;
    let name = validated_api_key_name(&input.name)
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    if let Some(expires) = input.expires_at.as_deref()
        && parse_rfc3339_epoch(expires).is_none()
    {
        return Err(fail(StatusCode::BAD_REQUEST, "expires_at must be RFC3339"));
    }
    if input
        .max_cost_micro_usd
        .is_some_and(|cap| cap == 0 || cap > i64::MAX as u64)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "max_cost_micro_usd is out of range",
        ));
    }
    let scope = validated_scope(
        &state.db,
        input.allowed_provider_ids.as_deref().unwrap_or_default(),
        input.allowed_models.as_deref().unwrap_or_default(),
    )
    .await?;
    let id = uuid::Uuid::new_v4().to_string();
    let token = format!("exo_{}", uuid::Uuid::new_v4().simple());
    let token_hash = token_hash(&token);
    let created_at = crate::infra::db::utc_timestamp_now().map_err(internal)?;
    let order_key = api_key_index_key(&created_at, &id).map_err(internal)?;
    let token_key = api_key_token_index_key(&token_hash);
    let mut record = Record::new()
        .with("id", Field::Text(id.clone()))
        .with("name", Field::Text(name.clone()))
        .with("token_hash", Field::Bytes(token_hash))
        .with("enabled", Field::Bool(true))
        .with("created_at", Field::Text(created_at))
        .with("last_used_at", Field::Null)
        .with("request_count", Field::I64(0))
        .with("request_count_generation", Field::I64(0))
        .with("spent_cost_lifetime_micro_usd", Field::I64(0))
        .with("spent_cost_reconciled", Field::Bool(true))
        .with(
            "max_cost_micro_usd",
            input
                .max_cost_micro_usd
                .and_then(|cap| i64::try_from(cap).ok())
                .map(Field::I64)
                .unwrap_or(Field::Null),
        )
        .with(
            "expires_at",
            input
                .expires_at
                .as_deref()
                .map(|value| Field::Text(value.to_owned()))
                .unwrap_or(Field::Null),
        );
    scope.write_to_record(&mut record).map_err(internal)?;
    let stored_id = id.clone();
    let index_id = id.clone();
    state
        .db
        .write(move |transaction| {
            transaction.put_api_key_if_absent(&stored_id, &record)?;
            transaction.put_api_key_created_index_if_absent(&order_key, &index_id)?;
            transaction.put_api_key_token_index_if_absent(&token_key, &index_id)?;
            // Overview totals read counters, never an index scan, so key
            // creation moves both counters in the same transaction. A new
            // key is always created enabled.
            bump_meta_counter(transaction, API_KEY_COUNT)?;
            bump_meta_counter(transaction, ENABLED_API_KEY_COUNT)?;
            Ok(())
        })
        .await
        .map_err(internal)?;
    audit_api_key_event(
        audit_family(context.as_ref().map(|c| &c.0)),
        "create",
        &id,
        "gateway api key created",
    );
    Ok(no_store_json(json!({
        "id":id,
        "name":name,
        "key":token,
        "warning":"Copy this key now. It is shown only once.",
        "allowed_provider_ids":scope.allowed_provider_ids(),
        "allowed_models":scope.stored_model_rules(),
        "max_cost_micro_usd":input.max_cost_micro_usd,
        "spent_cost_micro_usd":0,
        "expires_at":input.expires_at,
        "scope_restricted":!scope.is_unrestricted(),
        "scope_valid":true
    })))
}

pub(crate) async fn rotate_api_key(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    context: Option<Extension<crate::state::AdminRequestContext>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Response, (StatusCode, Json<Value>)> {
    require_api_key_step_up(&state, &headers, context.as_ref().map(|c| &c.0)).await?;
    let token = format!("exo_{}", uuid::Uuid::new_v4().simple());
    let new_hash = token_hash(&token);
    let stored_id = id.clone();
    let result = state
        .db
        .write(move |transaction| {
            let Some(mut record) = transaction.api_key_record(&stored_id)? else {
                return Ok(None);
            };
            let old_hash = record.bytes("token_hash")?.to_vec();
            transaction.delete_api_key_token_index(&api_key_token_index_key(&old_hash))?;
            transaction.put_api_key_token_index(&api_key_token_index_key(&new_hash), &stored_id)?;
            record.insert("token_hash", Field::Bytes(new_hash.clone()));
            transaction.put_api_key(&stored_id, &record)?;
            Ok(Some(record))
        })
        .await
        .map_err(internal)?;
    let Some(record) = result else {
        return Err(fail(StatusCode::NOT_FOUND, "API key not found"));
    };
    let key_id = record.text("id").map_err(internal)?;
    let name = record.text("name").map_err(internal)?;
    let enabled = record.boolean("enabled").map_err(internal)?;
    let scope = ApiKeyScope::from_record(&record);
    audit_api_key_event(
        audit_family(context.as_ref().map(|c| &c.0)),
        "rotate",
        key_id,
        "gateway api key secret rotated",
    );
    let spent = api_key_spent_cost(&state.db, &telemetry, key_id).await;
    Ok(no_store_json(json!({
        "spent_cost_micro_usd": spent,
        "max_cost_micro_usd": record.optional_integer("max_cost_micro_usd").ok().flatten().and_then(|value| u64::try_from(value).ok()),
        "expires_at": record.optional_text("expires_at").ok().flatten(),
        "id": key_id,
        "name": name,
        "prefix": format!("exo_{}", key_id.chars().take(8).collect::<String>()),
        "token": token,
        "enabled": enabled,
        "key": token,
        "warning": "Copy this key now. It is shown only once.",
        "allowed_provider_ids": scope.as_ref().map(ApiKeyScope::allowed_provider_ids).ok(),
        "allowed_models": scope.as_ref().map(ApiKeyScope::stored_model_rules).ok(),
        "scope_restricted": scope.as_ref().is_ok_and(|scope| !scope.is_unrestricted()),
        "scope_valid": scope.is_ok(),
    })))
}

/// Updates the editable fields of a gateway API key. Scope fields are replaced
/// together: sending one list without the other is rejected so a client can
/// never clear a restriction by omission.
pub(crate) async fn update_api_key(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    context: Option<Extension<crate::state::AdminRequestContext>>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(input): Json<ApiKeyUpdateInput>,
) -> ApiResult {
    let validated_name = match input.name.as_ref() {
        Some(raw) => Some(
            validated_api_key_name(raw)
                .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?,
        ),
        None => None,
    };
    if let Some(Some(expires)) = input.expires_at.as_ref()
        && parse_rfc3339_epoch(expires).is_none()
    {
        return Err(fail(StatusCode::BAD_REQUEST, "expires_at must be RFC3339"));
    }
    if input
        .max_cost_micro_usd
        .as_ref()
        .and_then(|cap| *cap)
        .is_some_and(|cap| cap == 0 || cap > i64::MAX as u64)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "max_cost_micro_usd is out of range",
        ));
    }
    // Widening scope, raising/removing the budget cap, or moving expiry
    // later are credential-equivalent changes and need the same step-up
    // proof as create/rotate/delete. Name/enabled-only edits do not.
    let touches_sensitive = input.allowed_provider_ids.is_some()
        || input.allowed_models.is_some()
        || input.max_cost_micro_usd.is_some()
        || input.expires_at.is_some();
    if touches_sensitive {
        require_api_key_step_up(&state, &headers, context.as_ref().map(|c| &c.0)).await?;
    }
    let scope = match (&input.allowed_provider_ids, &input.allowed_models) {
        (None, None) => None,
        (Some(providers), Some(models)) => {
            Some(validated_scope(&state.db, providers, models).await?)
        }
        // A partial scope update keeps the stored counterpart: renaming-carrying
        // edits that omit one list must never widen a restricted key.
        _ => {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "allowed_provider_ids and allowed_models must be provided together",
            ));
        }
    };
    let name = validated_name;
    let enabled = input.enabled;
    let max_cost = input.max_cost_micro_usd;
    let expires = input.expires_at;
    let update_id = id.clone();
    let spent_id = id.clone();
    let updated = state
        .db
        .write(move |transaction| {
            let Some(mut record) = transaction.api_key_record(&id)? else {
                return Ok(None);
            };
            if let Some(name) = name.as_ref() {
                record.insert("name", Field::Text(name.clone()));
            }
            if let Some(enabled) = enabled {
                // The enabled total moves only on an actual flip; resending
                // the stored value must not drift the counter.
                let was_enabled = record.boolean("enabled").unwrap_or(false);
                if enabled && !was_enabled {
                    bump_meta_counter(transaction, ENABLED_API_KEY_COUNT)?;
                } else if !enabled && was_enabled {
                    drop_meta_counter(transaction, ENABLED_API_KEY_COUNT)?;
                }
                record.insert("enabled", Field::Bool(enabled));
            }
            if let Some(scope) = scope.as_ref() {
                scope.write_to_record(&mut record)?;
            }
            if let Some(cap) = max_cost {
                record.insert(
                    "max_cost_micro_usd",
                    cap.and_then(|value| i64::try_from(value).ok())
                        .map(Field::I64)
                        .unwrap_or(Field::Null),
                );
            }
            if let Some(expires) = expires.as_ref() {
                record.insert(
                    "expires_at",
                    expires.clone().map(Field::Text).unwrap_or(Field::Null),
                );
            }
            transaction.put_api_key(&update_id, &record)?;
            let generation = transaction
                .meta_counter("statistics_generation")?
                .unwrap_or(0);
            let request_count = api_key_request_count(&record, generation)?;
            let spent = api_key_spent_cost_cached(&record);
            Ok(Some(api_key_json(&record, request_count, spent)?))
        })
        .await
        .map_err(internal)?;
    match updated {
        Some(updated) => {
            audit_api_key_event(
                audit_family(context.as_ref().map(|c| &c.0)),
                if touches_sensitive {
                    "update_sensitive"
                } else {
                    "update"
                },
                &spent_id,
                "gateway api key updated",
            );
            let spent = api_key_spent_cost(&state.db, &telemetry, &spent_id).await;
            let mut value = updated;
            if let Some(object) = value.as_object_mut() {
                object.insert("spent_cost_micro_usd".to_owned(), json!(spent));
            }
            Ok(Json(value))
        }
        None => Err(fail(StatusCode::NOT_FOUND, "API key not found")),
    }
}

pub(crate) async fn delete_api_key(
    State(state): State<crate::state::AdminRuntime>,
    State(_telemetry): State<crate::infra::telemetry::Telemetry>,
    context: Option<Extension<crate::state::AdminRequestContext>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult {
    require_api_key_step_up(&state, &headers, context.as_ref().map(|c| &c.0)).await?;
    let audit_id = id.clone();
    let result = state
        .db
        .write(move |transaction| {
            let Some(record) = transaction.api_key_record(&id)? else {
                return Ok(false);
            };
            let created_at = record.text("created_at")?.to_owned();
            let hash = record.bytes("token_hash")?.to_vec();
            transaction.delete_api_key(&id)?;
            transaction.delete_api_key_created_index(&api_key_index_key(&created_at, &id)?)?;
            transaction.delete_api_key_token_index(&api_key_token_index_key(&hash))?;
            // Overview totals read counters, never an index scan.
            drop_meta_counter(transaction, API_KEY_COUNT)?;
            if record.boolean("enabled").unwrap_or(false) {
                drop_meta_counter(transaction, ENABLED_API_KEY_COUNT)?;
            }
            // Drop this key's rolling aggregates (all three windows, the
            // per-key row and its top-index entry, plus the per-model
            // dimension rows) so deleted keys stop accumulating telemetry.
            // UsageMinutes rows are keyed by minute and are reclaimed by
            // the bounded retention expiry, not scanned here.
            for window in [24 * 60, 7 * 24 * 60, 30 * 24 * 60] {
                let window_key = crate::infra::telemetry::window_key(window, 1, &id)?;
                if let Some(record) = transaction.get::<Record>(Table::UsageWindows, &window_key)? {
                    let counts = crate::infra::telemetry::record_counts(&record)?;
                    if counts.requests > 0 {
                        let index_key = crate::infra::telemetry::top_index_key(
                            window,
                            1,
                            counts.requests,
                            &id,
                        )?;
                        transaction.delete(Table::StatisticsIndex, &index_key)?;
                    }
                }
                transaction.delete(Table::UsageWindows, &window_key)?;
                let model_prefix = format!("{window:05}/03/{id}/");
                transaction.delete_prefix(Table::UsageWindows, &model_prefix)?;
            }
            // C-6: loop in bounded pages. A single 1,000-row scan left every
            // additional run/event/index row orphaned after a key deletion.
            let prefix = format!("{id}/");
            loop {
                let run_indexes = transaction.stream_run_api_key_index_page(&prefix, 256)?;
                if run_indexes.is_empty() {
                    break;
                }
                for (index, run_id) in run_indexes {
                    if let Some(run) = transaction.stream_run(&run_id)? {
                        crate::infra::db::deduct_stream_retained_bytes(
                            transaction,
                            run.optional_integer("retained_bytes")?.unwrap_or(0),
                        )?;
                    }
                    transaction.delete_stream_run_api_key_index(&index)?;
                    transaction.delete_stream_run(&run_id)?;
                    transaction.delete_stream_events_prefix(&run_id)?;
                }
            }
            Ok(true)
        })
        .await
        .map_err(internal)?;
    if !result {
        return Err(fail(StatusCode::NOT_FOUND, "API key not found"));
    }
    audit_api_key_event(
        audit_family(context.as_ref().map(|c| &c.0)),
        "delete",
        &audit_id,
        "gateway api key deleted",
    );
    Ok(Json(json!({"ok":true})))
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    let mut encoded = String::with_capacity(bytes.len().saturating_mul(2));
    for byte in bytes {
        use std::fmt::Write as _;
        let _ = write!(encoded, "{byte:02x}");
    }
    encoded
}
