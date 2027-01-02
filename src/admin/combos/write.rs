//! Combo creation, import and updates.

use super::*;

pub(in crate::admin) async fn create_combo(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Json(input): Json<ComboInput>,
) -> ApiResult {
    create_item(&state, &gates, input, Some(MAX_ROUTE_TARGETS)).await
}

pub(in crate::admin) async fn import_combos(
    State(state): State<crate::state::AdminRuntime>,
    State(_gates): State<crate::state::GatewayGates>,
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
                if transaction.route_record(&item.id)?.is_some() {
                    let existing = transaction.route_record(&item.id)?.expect("checked above");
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
    Ok(Json(
        json!({"ok":true,"created":created_ids.len(),"ids":created_ids}),
    ))
}

pub(super) async fn create_item(
    state: &crate::state::AdminRuntime,
    _gates: &crate::state::GatewayGates,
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
            // Name is the public model alias, so it must be unique across
            // combos; the gateway resolves a name to exactly one route.
            let name_conflict = !transaction.route_ids_by_name(&route_name, 1)?.is_empty();
            if name_conflict {
                return Err(StorageError::Conflict);
            }
            if let Some(existing) = transaction.route_record(&id)? {
                // Same id + same idempotency key + same name is a replay of
                // a create whose response was lost; anything else conflicts.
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
    let combo_id = input.id;
    Ok(Json(
        json!({"ok":true,"id":combo_id.clone(),"combo_id":combo_id}),
    ))
}

pub(in crate::admin) async fn update_combo_enabled(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
    Json(input): Json<ComboEnabledInput>,
) -> ApiResult {
    let id_for_write = id.clone();
    let expected = input.expected_updated_at.clone();
    let updated_at = state
        .db
        .write(move |transaction| {
            let Some(mut route) = transaction.route_record(&id_for_write)? else {
                return Ok(None);
            };
            if let Some(expected) = expected.as_deref()
                && route.optional_text("updated_at")?.unwrap_or_default() != expected
            {
                return Err(StorageError::Conflict);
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

pub(in crate::admin) async fn update_combo(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
    Json(input): Json<ComboInput>,
) -> ApiResult {
    update_item(&state, &gates, id, input, Some(MAX_ROUTE_TARGETS)).await
}

pub(super) async fn update_item(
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
    let preserve_description = input.description.is_none();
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
                let current = old_route.optional_text("updated_at")?.unwrap_or_default();
                if current != expected {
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
            if preserve_description && let Some(description) = old_route.optional_text("description")? {
                updated_route.insert("description", Field::Text(description.to_owned()));
            }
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
    Ok(Json(json!({"ok":true})))
}
