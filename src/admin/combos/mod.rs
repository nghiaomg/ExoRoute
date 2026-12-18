use super::*;
use crate::config::MAX_ROUTE_TARGETS;
use crate::infra::db::stores::{ProviderReadStore, RouteStore, RouteStoreMut};
use crate::infra::storage::{Field, Record, StorageError};

mod references;
mod storage;
mod validation;

const COMBO_MODEL_TTL: std::time::Duration = std::time::Duration::from_secs(2);

fn invalidate_combo_models(
    _state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
) {
    gates
        .combo_models
        .epoch
        .fetch_add(1, std::sync::atomic::Ordering::AcqRel);
}

async fn cached_combo_models(
    gates: &crate::state::GatewayGates,
    key: &str,
    epoch: u64,
) -> Option<std::sync::Arc<Vec<serde_json::Value>>> {
    let guard = gates.combo_models.cache.lock().await;
    let (cached_key, cached_epoch, stored_at, models) = guard.as_ref()?;
    (cached_key == key && *cached_epoch == epoch && stored_at.elapsed() <= COMBO_MODEL_TTL)
        .then(|| std::sync::Arc::clone(models))
}

use references::{
    MAX_DELETE_BLOCKERS_NAMED, PendingCombo, ensure_reference_graph, referencing_combo_names,
    validate_combo_references,
};
#[cfg(test)]
pub(super) use storage::route_target_key;
pub(super) use storage::{route_name_index_key, route_target_provider_index_prefix};
#[cfg(test)]
pub(crate) use storage::{route_target_combo_index_key, route_target_provider_index_key};

pub(crate) use references::{ComboNode, ComboReferences, ComboStore, validate_stored_graph};
use storage::{route_record, route_target_records, save_combo};
use validation::{apply_path_id_for_update, validate_combo, validate_saved_combo_models};

/// Page/scan bound for combo and route-target reads. This is a sanity limit on
/// how much is read at once, not the number of targets a combo may declare;
/// that cap is `crate::config::MAX_ROUTE_TARGETS`, shared with the gateway.
pub(super) const MAX_ROUTE_TARGETS_PAGE: usize = 10_000;
pub(super) const MAX_ROUTE_ID_BYTES: usize = 128;
const MAX_PROVIDER_ID_BYTES: usize = 128;
const MAX_MODEL_BYTES: usize = 256;
const COMBO_PROVIDER_OPTIONS_PAGE_SIZE: usize = 200;
const MAX_COMBO_PROVIDER_CURSOR_BYTES: usize = 256;
const ROUTE_NAME_INDEX_PREFIX: &str = "name/";

fn yes() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ComboBatchImportInput {
    #[serde(default)]
    pub idempotency_key: Option<String>,
    pub combos: Vec<ComboInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ComboTargetInput {
    #[serde(default)]
    pub provider_id: String,
    #[serde(default)]
    pub model: String,
    /// Set for a nested combo target, which stores no provider of its own.
    pub combo_id: Option<String>,
    pub protocol: Option<String>,
    #[serde(default)]
    pub priority: u32,
    #[serde(default = "yes")]
    pub enabled: bool,
    pub weight: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ComboInput {
    #[serde(default)]
    pub id: String,
    /// Optimistic-concurrency token for full-replace updates: the
    /// `updated_at` the client last saw. Absent on create/toggle.
    #[serde(default)]
    pub expected_updated_at: Option<String>,
    /// Idempotency key for create: a retry with the same key and payload
    /// returns the existing combo instead of colliding on the slug id.
    #[serde(default)]
    pub idempotency_key: Option<String>,
    pub name: String,
    #[serde(default = "priority")]
    pub strategy: String,
    #[serde(default = "all_protocols")]
    pub accepted_protocols: Vec<String>,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub retry_until_success: bool,
    #[serde(default)]
    pub targets: Vec<ComboTargetInput>,
}

#[derive(Debug, Default, Deserialize)]
pub(super) struct ComboProviderOptionsQuery {
    pub(super) cursor: Option<String>,
}

#[derive(Debug, Serialize)]
struct ComboProviderOption {
    id: String,
    name: String,
    adapter_id: String,
    supported_upstream_protocols: Vec<&'static str>,
    enabled: bool,
}

fn priority() -> String {
    "priority".to_owned()
}

fn all_protocols() -> Vec<String> {
    vec![
        "chat_completions".into(),
        "responses".into(),
        "messages".into(),
    ]
}

#[derive(Debug, Serialize)]
struct ComboView {
    id: String,
    name: String,
    strategy: String,
    accepted_protocols: Vec<String>,
    enabled: bool,
    retry_until_success: bool,
    /// Last-write timestamp; clients echo it back as `expected_updated_at`.
    updated_at: String,
    targets: Vec<ComboTargetInput>,
}

#[derive(Debug, Default, Deserialize)]
pub(super) struct ComboListQuery {
    pub(super) cursor: Option<String>,
    pub(super) limit: Option<usize>,
}

pub(super) async fn list_routes(
    State(state): State<crate::state::AdminRuntime>,
    State(_gates): State<crate::state::GatewayGates>,
    Query(query): Query<ComboListQuery>,
) -> ApiResult {
    list_items(&state, false, query).await
}

pub(super) async fn list_combos(
    State(state): State<crate::state::AdminRuntime>,
    State(_gates): State<crate::state::GatewayGates>,
    Query(query): Query<ComboListQuery>,
) -> ApiResult {
    list_items(&state, true, query).await
}

pub(super) async fn list_provider_options(
    State(state): State<crate::state::AdminRuntime>,
    State(_gates): State<crate::state::GatewayGates>,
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
                Ok(ComboView {
                    id: route_id.clone(),
                    name: record.text("name")?.to_owned(),
                    strategy: record.text("strategy")?.to_owned(),
                    accepted_protocols: protocols,
                    enabled: record.boolean("enabled")?,
                    retry_until_success: stored_retry_until_success(&record)?,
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

pub(crate) fn stored_retry_until_success(record: &Record) -> Result<bool, StorageError> {
    record.route_retry_until_success()
}

pub(super) async fn create_route(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Json(input): Json<ComboInput>,
) -> ApiResult {
    // Legacy routes share the gateway's 32-target expansion cap; allowing
    // 10k here only produced records the gateway would refuse to route.
    create_item(&state, &gates, input, Some(MAX_ROUTE_TARGETS)).await
}

pub(super) async fn create_combo(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Json(input): Json<ComboInput>,
) -> ApiResult {
    create_item(&state, &gates, input, Some(MAX_ROUTE_TARGETS)).await
}

pub(super) async fn import_combos(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Json(input): Json<ComboBatchImportInput>,
) -> ApiResult {
    if input.combos.is_empty() || input.combos.len() > 100 {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "import batch must contain between 1 and 100 combos",
        ));
    }
    let batch_key = input
        .idempotency_key
        .clone()
        .filter(|key| !key.trim().is_empty());
    let mut prepared: Vec<(ComboInput, PendingCombo)> = Vec::with_capacity(input.combos.len());
    for mut item in input.combos {
        validate_combo(&item, Some(MAX_ROUTE_TARGETS))?;
        validate_saved_combo_models(&state, &item).await?;
        item.name = item.name.trim().to_owned();
        item.strategy = item.strategy.trim().to_owned();
        if item.id.trim().is_empty() {
            item.id = resource_id(&item.name);
        } else {
            item.id = item.id.trim().to_owned();
        }
        let pending = PendingCombo::from_input(&item);
        validate_combo_references(&state, item.id.clone(), pending.clone()).await?;
        if item
            .idempotency_key
            .as_deref()
            .is_none_or(|key| key.trim().is_empty())
        {
            item.idempotency_key = batch_key.clone();
        }
        prepared.push((item, pending));
    }
    // One write transaction for the whole batch: any conflict rolls back
    // every item, so a failure at element N cannot leave N-1 combos behind.
    let created_ids: Vec<String> = state
        .db
        .write(move |transaction| {
            let mut ids = Vec::with_capacity(prepared.len());
            for (item, pending) in &prepared {
                let name_conflict = !transaction.route_ids_by_name(&item.name, 1)?.is_empty();
                if name_conflict {
                    let existing_is_replay =
                        transaction.route_record(&item.id)?.is_some_and(|existing| {
                            let key_matches = item.idempotency_key.as_deref().is_some_and(|key| {
                                existing
                                    .optional_text("idempotency_key")
                                    .is_ok_and(|stored| stored == Some(key))
                            });
                            let name_matches = existing
                                .optional_text("name")
                                .is_ok_and(|stored| stored == Some(item.name.as_str()));
                            key_matches && name_matches
                        });
                    if !existing_is_replay {
                        return Err(StorageError::Conflict);
                    }
                    ids.push(item.id.clone());
                    continue;
                }
                if let Some(existing) = transaction.route_record(&item.id)? {
                    let key_matches = item.idempotency_key.as_deref().is_some_and(|key| {
                        existing
                            .optional_text("idempotency_key")
                            .is_ok_and(|stored| stored == Some(key))
                    });
                    let name_matches = existing
                        .optional_text("name")
                        .is_ok_and(|stored| stored == Some(item.name.as_str()));
                    if key_matches && name_matches {
                        ids.push(item.id.clone());
                        continue;
                    }
                    return Err(StorageError::Conflict);
                }
                ensure_reference_graph(&*transaction, &item.id, pending)?;
                let route = route_record(item)?;
                let name_index = route_name_index_key(&item.name, &item.id)?;
                let targets = route_target_records(item)?;
                save_combo(transaction, &item.id, &route, &name_index, &targets, false)?;
                ids.push(item.id.clone());
            }
            Ok(ids)
        })
        .await
        .map_err(|error| {
            if error.is_conflict() {
                fail(
                    StatusCode::CONFLICT,
                    "A combo with this name or ID already exists.",
                )
            } else {
                internal(error)
            }
        })?;
    invalidate_combo_models(&state, &gates);
    Ok(Json(
        json!({"ok":true,"created":created_ids.len(),"ids":created_ids}),
    ))
}

async fn create_item(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    mut input: ComboInput,
    max_targets: Option<usize>,
) -> ApiResult {
    validate_combo(&input, max_targets)?;
    validate_saved_combo_models(state, &input).await?;
    input.name = input.name.trim().to_owned();
    input.strategy = input.strategy.trim().to_owned();
    if input.id.trim().is_empty() {
        input.id = resource_id(&input.name);
    } else {
        input.id = input.id.trim().to_owned();
    }
    let id = input.id.clone();
    let pending = PendingCombo::from_input(&input);
    validate_combo_references(state, id.clone(), pending.clone()).await?;
    let route = route_record(&input).map_err(internal)?;
    let name_index = route_name_index_key(&input.name, &id).map_err(internal)?;
    let route_name = input.name.clone();
    let input_idempotency_key = input.idempotency_key.clone();
    let targets = route_target_records(&input).map_err(internal)?;
    state
        .db
        .write(move |transaction| {
            // Idempotent replay first: the same id + key + name is a retry of
            // a create whose response was lost. Checking the name clash
            // before this would make the replay branch unreachable.
            if let Some(existing) = transaction.route_record(&id)? {
                let key_matches = input_idempotency_key.as_deref().is_some_and(|key| {
                    existing
                        .optional_text("idempotency_key")
                        .is_ok_and(|stored| stored == Some(key))
                });
                let name_matches = existing.optional_text("name")? == Some(route_name.as_str());
                if key_matches && name_matches {
                    return Ok(true);
                }
                return Err(StorageError::Conflict);
            }
            // Name is the public model alias, so it must be unique across
            // combos; the gateway resolves a name to exactly one route.
            let name_conflict = !transaction.route_ids_by_name(&route_name, 1)?.is_empty();
            if name_conflict {
                return Err(StorageError::Conflict);
            }
            ensure_reference_graph(&*transaction, &id, &pending)?;
            save_combo(transaction, &id, &route, &name_index, &targets, false)?;
            Ok(true)
        })
        .await
        .map_err(|error| {
            if error.is_conflict() {
                fail(
                    StatusCode::CONFLICT,
                    "A combo with this name or ID already exists.",
                )
            } else {
                internal(error)
            }
        })?;
    invalidate_combo_models(state, gates);
    let combo_id = input.id;
    Ok(Json(
        json!({"ok":true,"id":combo_id.clone(),"combo_id":combo_id}),
    ))
}

/// Partial update for the card toggle: only `enabled` may change here.
/// A full ComboInput would force callers to resend every field, and a
/// missing field silently widened protocols or dropped target overrides.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ComboEnabledInput {
    pub enabled: bool,
    #[serde(default)]
    pub expected_updated_at: Option<String>,
}

pub(super) async fn update_combo_enabled(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
    Json(input): Json<ComboEnabledInput>,
) -> ApiResult {
    let id_for_write = id.clone();
    let expected = input.expected_updated_at.clone();
    let enabling = input.enabled;
    let updated_at = state
        .db
        .write(move |transaction| {
            let Some(mut route) = transaction.route_record(&id_for_write)? else {
                return Ok(None);
            };
            if let Some(expected) = expected.as_deref()
                && route.optional_text("updated_at")? != Some(expected)
            {
                return Err(StorageError::Conflict);
            }
            // Enabling revalidates the reference graph in this transaction:
            // a nested combo deleted while this combo was disabled must not
            // let the combo silently come back as a permanently-503 route.
            // Disabling never needs the check.
            if enabling {
                let rows = transaction.route_targets(&id_for_write, MAX_ROUTE_TARGETS_PAGE)?;
                let records: Vec<Record> = rows.into_iter().map(|(_, record)| record).collect();
                let pending = PendingCombo::from_target_records(records.iter())?;
                ensure_reference_graph(&*transaction, &id_for_write, &pending)?;
            }
            route.insert("enabled", Field::Bool(input.enabled));
            route.insert(
                "updated_at",
                Field::Text(crate::infra::db::utc_timestamp_now()?),
            );
            let stamp = route.text("updated_at")?.to_owned();
            transaction.put_route(&id_for_write, &route)?;
            Ok(Some(stamp))
        })
        .await
        .map_err(|error| {
            if error.is_conflict() {
                fail(StatusCode::CONFLICT, "combo was changed by someone else")
            } else {
                internal(error)
            }
        })?;
    match updated_at {
        Some(stamp) => {
            gates.clear_route_runtime_state(&id).await;
            Ok(Json(json!({"ok":true,"updated_at":stamp})))
        }
        None => Err(fail(StatusCode::NOT_FOUND, "combo not found")),
    }
}

pub(super) async fn update_route(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
    Json(input): Json<ComboInput>,
) -> ApiResult {
    update_item(&state, &gates, id, input, Some(MAX_ROUTE_TARGETS)).await
}

pub(super) async fn update_combo(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
    Json(input): Json<ComboInput>,
) -> ApiResult {
    update_item(&state, &gates, id, input, Some(MAX_ROUTE_TARGETS)).await
}

async fn update_item(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    id: String,
    mut input: ComboInput,
    max_targets: Option<usize>,
) -> ApiResult {
    apply_path_id_for_update(&id, &mut input)
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    validate_combo(&input, max_targets)?;
    validate_saved_combo_models(state, &input).await?;
    input.name = input.name.trim().to_owned();
    input.strategy = input.strategy.trim().to_owned();
    let pending = PendingCombo::from_input(&input);
    validate_combo_references(state, id.clone(), pending.clone()).await?;
    let route = route_record(&input).map_err(internal)?;
    let name_index = route_name_index_key(&input.name, &id).map_err(internal)?;
    let route_name = input.name.clone();
    let expected_updated_at = input.expected_updated_at.clone();
    let targets = route_target_records(&input).map_err(internal)?;
    let id_for_write = id.clone();
    let updated = state
        .db
        .write(move |transaction| {
            let Some(old_route) = transaction.route_record(&id_for_write)? else {
                return Ok(false);
            };
            // Optimistic concurrency: a stale full-replace must conflict
            // instead of silently overwriting a newer save.
            if let Some(expected) = expected_updated_at.as_deref() {
                let current = old_route.optional_text("updated_at")?;
                if current != Some(expected) {
                    return Err(StorageError::Conflict);
                }
            }
            // Renaming onto another combo's alias would make gateway
            // resolution ambiguous; reject it inside the same transaction.
            let others = transaction.route_ids_by_name(&route_name, 2)?;
            if others.iter().any(|other_id| other_id != &id_for_write) {
                return Err(StorageError::Conflict);
            }
            ensure_reference_graph(&*transaction, &id_for_write, &pending)?;
            let old_name_index = route_name_index_key(old_route.text("name")?, &id_for_write)?;
            transaction.delete_route_name_index(&old_name_index)?;
            let mut updated_route = route.clone();
            updated_route.insert(
                "created_at",
                Field::Text(old_route.text("created_at")?.to_owned()),
            );
            save_combo(
                transaction,
                &id_for_write,
                &updated_route,
                &name_index,
                &targets,
                true,
            )?;
            Ok(true)
        })
        .await
        .map_err(|error| {
            if error.is_conflict() {
                fail(
                    StatusCode::CONFLICT,
                    "combo was changed by someone else, or the new name is already used by another combo",
                )
            } else {
                internal(error)
            }
        })?;
    if !updated {
        return Err(fail(StatusCode::NOT_FOUND, "combo not found"));
    }
    gates.clear_route_runtime_state(&id).await;
    invalidate_combo_models(state, gates);
    Ok(Json(json!({"ok":true})))
}

pub(super) async fn delete_route(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
) -> ApiResult {
    delete_item(&state, &gates, id).await
}

pub(super) async fn delete_combo(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
) -> ApiResult {
    delete_item(&state, &gates, id).await
}

/// Why a combo deletion did or did not happen. The blocked case carries no data
/// because the write closure cannot return one; the names are read afterwards.
enum DeleteOutcome {
    Deleted,
    Missing,
    Referenced,
}

async fn delete_item(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    id: String,
) -> ApiResult {
    let route_id = id.clone();
    let outcome = state
        .db
        .write(move |transaction| {
            let Some(route) = transaction.route_record(&id)? else {
                return Ok(DeleteOutcome::Missing);
            };
            // A combo another combo points at cannot be removed: the parent
            // would keep resolving to a dangling reference. Checked in the same
            // transaction as the delete so a concurrent save cannot slip past.
            // Only enabled referrers block deletion: a disabled parent
            // contributes nothing to routing. Stale index entries whose
            // route no longer exists are repaired here instead of blocking
            // deletion forever.
            let referrers = transaction.referencing_routes(&id)?;
            let mut enabled_referrers = 0usize;
            for referrer_id in &referrers {
                match transaction.route_record(referrer_id)? {
                    Some(parent) if parent.boolean("enabled")? => enabled_referrers += 1,
                    Some(_) => {}
                    None => {
                        // Repair: drop stale combo-index entries for this target.
                        let stale = transaction.route_target_combo_index_page(&id, 4097)?;
                        for (stale_key, stale_route) in stale {
                            if &stale_route == referrer_id {
                                transaction.delete_route_target_combo_index_key(&stale_key)?;
                            }
                        }
                    }
                }
            }
            if enabled_referrers > 0 {
                return Ok(DeleteOutcome::Referenced);
            }
            let name_index = route_name_index_key(route.text("name")?, &id)?;
            transaction.delete_route(&id)?;
            transaction.delete_route_name_index(&name_index)?;
            crate::infra::db::proxies::drop_meta_counter(
                transaction,
                crate::infra::db::stores::COMBO_COUNT,
            )?;
            crate::infra::db::proxies::drop_meta_counter(transaction, "route_count")?;
            let targets = transaction.route_targets(&id, MAX_ROUTE_TARGETS_PAGE)?;
            for (target_key, target) in targets {
                transaction.delete_route_target(&target_key)?;
                if let Some(provider_id) = target.optional_text("provider_id")? {
                    transaction.delete_route_target_provider_index(provider_id, &target_key)?;
                }
                if let Some(combo_id) = target.optional_text("combo_id")? {
                    transaction.delete_route_target_combo_index(combo_id, &target_key)?;
                }
            }
            Ok(DeleteOutcome::Deleted)
        })
        .await
        .map_err(internal)?;
    match outcome {
        DeleteOutcome::Missing => Err(fail(StatusCode::NOT_FOUND, "combo not found")),
        DeleteOutcome::Referenced => Err(delete_blocked_error(state, &route_id).await),
        DeleteOutcome::Deleted => {
            gates.clear_route_runtime_state(&route_id).await;
            invalidate_combo_models(state, gates);
            Ok(Json(json!({"ok":true})))
        }
    }
}

/// The 409 for deleting a combo that nested combos still point at. Naming the
/// first few referrers is what makes the block actionable; the read is only for
/// the message, so a failed lookup falls back to the generic wording.
async fn delete_blocked_error(
    state: &crate::state::AdminRuntime,
    combo_id: &str,
) -> (StatusCode, Json<Value>) {
    let combo_id = combo_id.to_owned();
    let names = state
        .db
        .read({
            let combo_id = combo_id.clone();
            move |transaction| referencing_combo_names(transaction, &combo_id)
        })
        .await
        .unwrap_or_else(|error| {
            // The delete decision itself was enforced in the write
            // transaction; this read only words the 409. Log instead of
            // silently degrading to the generic message.
            tracing::warn!(
                %error,
                combo_id,
                "could not look up combos referencing a combo being deleted; reporting the generic block message"
            );
            Vec::new()
        });
    let total = names.len();
    let message = if names.is_empty() {
        "This combo is referenced by another combo. Remove the nested reference before deleting it."
            .to_owned()
    } else if total >= MAX_DELETE_BLOCKERS_NAMED {
        format!(
            "This combo is referenced by {} and {total} others in total. Remove the nested references before deleting it.",
            names.join(", ")
        )
    } else {
        format!(
            "This combo is referenced by {}. Remove the nested references before deleting it.",
            names.join(", ")
        )
    };
    fail(StatusCode::CONFLICT, message)
}

async fn build_combo_models(
    state: &crate::state::AdminRuntime,
) -> Result<Vec<serde_json::Value>, StorageError> {
    state
        .db
        .read(|transaction| {
            let targets = transaction.all_route_target_rows(100_001)?;
            if targets.len() > 100_000 {
                return Err(StorageError::Busy);
            }
            let mut routes = std::collections::HashMap::<String, Record>::new();
            let mut providers = std::collections::HashMap::<String, Record>::new();
            let mut models = Vec::with_capacity(targets.len());
            for (target_key, target) in targets {
                let route_id = target.text("route_id")?.to_owned();
                // A nested combo reference has no provider of its own, and its
                // targets are listed under the combo it points at, so the model
                // list stays complete without expanding references here.
                let Some(provider_id) = target.optional_text("provider_id")? else {
                    continue;
                };
                let provider_id = provider_id.to_owned();
                if !routes.contains_key(&route_id)
                    && let Some(route) = transaction.route_record(&route_id)?
                {
                    routes.insert(route_id.clone(), route);
                }
                if !providers.contains_key(&provider_id)
                    && let Some(provider) = transaction.provider_record(&provider_id)?
                {
                    providers.insert(provider_id.clone(), provider);
                }
                let (Some(route), Some(provider)) =
                    (routes.get(&route_id), providers.get(&provider_id))
                else {
                    continue;
                };
                if !route.boolean("enabled")?
                    || !target.boolean("enabled")?
                    || !provider.boolean("enabled")?
                {
                    continue;
                }
                let route_name = route.text("name")?.to_owned();
                let priority = target.integer("priority")?;
                models.push((
                    route_name.clone(),
                    priority,
                    target_key,
                    json!({
                        "combo_id": route_id,
                        "combo_name": route_name,
                        "route_id": route_id,
                        "route_name": route.text("name")?,
                        "provider_id": provider_id,
                        "provider_name": provider.text("name")?,
                        "model": target.text("model")?,
                        "enabled": target.boolean("enabled")?
                    }),
                ));
            }
            models.sort_by(|left, right| {
                left.0
                    .cmp(&right.0)
                    .then_with(|| left.1.cmp(&right.1))
                    .then_with(|| left.2.cmp(&right.2))
            });
            Ok(models
                .into_iter()
                .map(|(_, _, _, value)| value)
                .collect::<Vec<_>>())
        })
        .await
}

pub(super) async fn list_models(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
) -> ApiResult {
    let epoch = gates
        .combo_models
        .epoch
        .load(std::sync::atomic::Ordering::Acquire);
    let cache_key = format!("{}|{epoch}", state.config.database_path.display());
    if let Some(models) = cached_combo_models(&gates, &cache_key, epoch).await {
        return Ok(Json(json!({"models":models.as_ref()})));
    }
    let models = std::sync::Arc::new(build_combo_models(&state).await.map_err(internal)?);
    {
        let mut guard = gates.combo_models.cache.lock().await;
        *guard = Some((
            cache_key,
            epoch,
            std::time::Instant::now(),
            std::sync::Arc::clone(&models),
        ));
    }
    Ok(Json(json!({"models":models.as_ref()})))
}

#[cfg(test)]
mod tests;
