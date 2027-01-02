//! Combo deletion and the references that block it.

use super::*;

pub(in crate::admin) async fn delete_combo(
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

pub(super) async fn delete_item(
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
