pub(crate) use super::key_portal::api_key_spent_cost;
use super::key_portal::{api_key_spent_cost_cached, parse_rfc3339_epoch};
use super::*;
use crate::infra::storage::{Field, Record};
use crate::security::api_key_scope::ApiKeyScope;

use super::list::*;
const MAX_CAPTURE_HOURS: u32 = 7 * 24;

pub(crate) async fn create_api_key(
    State(state): State<crate::state::AdminRuntime>,
    Json(input): Json<ApiKeyInput>,
) -> ApiResult {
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
    let rpm = validated_rpm(input.rpm).map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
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
        .with("priority", Field::Bool(input.priority))
        .with("created_at", Field::Text(created_at))
        .with("last_used_at", Field::Null)
        .with("request_count", Field::I64(0))
        .with("request_count_generation", Field::I64(0))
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
        )
        .with(
            "rpm",
            rpm.and_then(|value| i64::try_from(value).ok())
                .map(Field::I64)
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
            transaction.put_api_key_token_index_if_absent(&token_key, &index_id)
        })
        .await
        .map_err(internal)?;
    Ok(Json(json!({
        "id":id,
        "name":name,
        "key":token,
        "warning":"Copy this key now. It is shown only once.",
        "allowed_provider_ids":scope.allowed_provider_ids(),
        "allowed_models":scope.stored_model_rules(),
        "max_cost_micro_usd":input.max_cost_micro_usd,
        "rpm":rpm,
        "priority":input.priority,
        "spent_cost_micro_usd":0,
        "expires_at":input.expires_at,
        "scope_restricted":!scope.is_unrestricted(),
        "scope_valid":true
    })))
}

pub(crate) async fn rotate_api_key(
    State(state): State<crate::state::AdminRuntime>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
    Path(id): Path<String>,
) -> ApiResult {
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
    let spent = api_key_spent_cost(&state.db, &telemetry, key_id).await;
    Ok(Json(json!({
        "spent_cost_micro_usd": spent,
        "max_cost_micro_usd": record.optional_integer("max_cost_micro_usd").ok().flatten().and_then(|value| u64::try_from(value).ok()),
        "rpm": record.optional_integer("rpm").ok().flatten().and_then(|value| u64::try_from(value).ok()),
        "priority": matches!(record.field("priority"), Some(Field::Bool(true))),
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
    let rpm = match input.rpm {
        Some(value) => {
            Some(validated_rpm(value).map_err(|message| fail(StatusCode::BAD_REQUEST, message))?)
        }
        None => None,
    };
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
    let rpm = rpm.flatten();
    let priority = input.priority;
    let capture_until = match input.capture_hours {
        None => None,
        Some(0) => Some(Field::Null),
        Some(hours) if hours > MAX_CAPTURE_HOURS => {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "capture_hours must be at most 168",
            ));
        }
        Some(_) if state.config.master_key.is_none() => {
            return Err(fail(
                StatusCode::CONFLICT,
                "Set EXOROUTE_MASTER_KEY before capturing request content.",
            ));
        }
        Some(hours) => Some(Field::I64(
            crate::support::clock::unix_seconds() + i64::from(hours) * 3600,
        )),
    };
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
            if let Some(priority) = priority {
                record.insert("priority", Field::Bool(priority));
            }
            if let Some(until) = capture_until.as_ref() {
                record.insert("capture_until", until.clone());
            }
            if let Some(enabled) = enabled {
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
            if let Some(rpm) = rpm {
                record.insert(
                    "rpm",
                    i64::try_from(rpm).map(Field::I64).unwrap_or(Field::Null),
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
    Path(id): Path<String>,
) -> ApiResult {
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
