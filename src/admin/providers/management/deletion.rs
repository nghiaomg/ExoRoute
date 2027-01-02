use super::super::super::{ApiResult, fail, internal};
use super::super::{
    PROVIDER_DELETE_BATCH_SIZE, PROVIDER_DELETE_RECOVERY_INTERVAL, PROVIDER_DELETE_RETRY_INTERVAL,
    ProviderDeletionPhase, notify_enabled_provider_count_changed, provider_api_key_index_keys,
    provider_model_prefix_value, provider_name_index_key, provider_prefix_index_key,
    validate_provider_deletion_state,
};
use crate::infra::db::PendingProviderDeletionStore;
use crate::infra::db::ProviderDeletionApiKeyStore;
use crate::infra::db::ProviderDeletionIdentityStore;
use crate::infra::db::ProviderDeletionModelStore;
use crate::infra::db::ProviderDeletionRouteTargetStore;
use crate::infra::db::stores::ProviderReadStore;
use crate::infra::db::stores::ProviderStore;
use crate::infra::db::stores::ProviderStoreMut;
use crate::infra::storage::Field;
use crate::infra::storage::StorageError;
use crate::state::GatewayRuntime;
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use serde_json::json;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ProviderDeletionStep {
    InProgress,
    Complete,
    NotPending,
}

enum MarkProviderDeletion {
    Missing,
    Protected,
    Pending,
}

/// Starts deletion atomically with disabling provider routing. The provider row
/// itself is the durable job record: every cleanup batch updates its phase in
/// the same database transaction as the deletions, so startup can resume safely.
async fn mark_provider_deleting(
    db: &crate::infra::storage::Database,
    id: String,
) -> Result<MarkProviderDeletion, StorageError> {
    db.write(move |transaction| {
        let Some(mut provider) = transaction.provider_record(&id)? else {
            return Ok(MarkProviderDeletion::Missing);
        };
        if validate_provider_deletion_state(&provider)? {
            return Ok(MarkProviderDeletion::Pending);
        }

        let adapter_id = provider.text("adapter_id")?;
        if adapter_id != crate::provider_adapters::GENERIC_ADAPTER_ID
            && crate::provider_adapters::capabilities(adapter_id).is_some()
        {
            return Ok(MarkProviderDeletion::Protected);
        }

        let name_index = provider_name_index_key(provider.text("name")?, &id)?;
        let model_prefix = provider_model_prefix_value(&provider, &id)?;
        let prefix_index = provider_prefix_index_key(&model_prefix)?;
        provider.insert("enabled", Field::Bool(false));
        provider.insert("deleting", Field::Bool(true));
        provider.insert(
            "deletion_phase",
            Field::Text(ProviderDeletionPhase::RouteTargets.as_str().to_owned()),
        );
        transaction.delete_provider_name_index(&name_index)?;
        transaction.delete_provider_prefix_index(&prefix_index)?;
        transaction.put_provider_deletion_index(&id)?;
        transaction.decrement_provider_count()?;
        transaction.put_provider(&id, &provider)?;
        Ok(MarkProviderDeletion::Pending)
    })
    .await
}

/// Removes at most one fixed-size page from one table. Rows are removed from
/// the front of the provider-scoped prefix, so the durable phase is sufficient
/// to resume: the next transaction starts at the first remaining row. This
/// avoids persisting a cursor that could skip rows after backup/import restore.
fn delete_api_key_batch<T>(
    transaction: &mut T,
    id: &str,
    row_limit: usize,
) -> Result<(bool, i64, i64), StorageError>
where
    T: ProviderDeletionApiKeyStore + ProviderStore,
{
    let rows = transaction.provider_api_key_rows_window(id, row_limit)?;
    let exhausted = rows.len() <= PROVIDER_DELETE_BATCH_SIZE;
    let mut deleted_count = 0_i64;
    let mut deleted_invalid_count = 0_i64;
    for (index, key_id) in rows.into_iter().take(PROVIDER_DELETE_BATCH_SIZE) {
        if let Some(key) = transaction.provider_api_key(&key_id)?
            && key.text("id")? == key_id
            && key.text("provider_id")? == id
        {
            let (_, created_index, _) = provider_api_key_index_keys(&key)?;
            transaction.delete_provider_usage_meters_prefix(&key_id)?;
            transaction.delete_provider_api_key_row(&key_id)?;
            transaction.delete_provider_api_key_created_row(&created_index)?;
            if let Some(identity_index) =
                crate::admin::providers::provider_api_key_identity_index_key(&key)?
            {
                transaction.delete_provider_api_key_index_row(&identity_index)?;
            }
            if key.boolean("invalid")? {
                deleted_invalid_count = deleted_invalid_count.saturating_add(1);
            }
            deleted_count = deleted_count.saturating_add(1);
        }
        let available = crate::infra::db::provider_api_key_index_key(id, &key_id, true)?;
        transaction.delete_provider_api_key_availability_row(&available)?;
        transaction.delete_provider_api_key_index_row(&index)?;
    }
    Ok((exhausted, deleted_count, deleted_invalid_count))
}

pub(crate) async fn provider_deletion_step(
    db: &crate::infra::storage::Database,
    id: String,
) -> Result<ProviderDeletionStep, StorageError> {
    db.write(move |transaction| {
        let Some(mut provider) = transaction.provider_record(&id)? else {
            transaction.delete_provider_deletion_index(&id)?;
            return Ok(ProviderDeletionStep::Complete);
        };
        if !validate_provider_deletion_state(&provider)? {
            transaction.delete_provider_deletion_index(&id)?;
            return Ok(ProviderDeletionStep::NotPending);
        }
        let phase = ProviderDeletionPhase::parse(provider.text("deletion_phase")?)?;
        let row_limit = PROVIDER_DELETE_BATCH_SIZE.saturating_add(1);
        let transition = match phase {
            ProviderDeletionPhase::ApiKeys => {
                let (exhausted, deleted_count, deleted_invalid_count) =
                    delete_api_key_batch(transaction, &id, row_limit)?;
                provider.insert(
                    "api_key_count",
                    Field::I64(
                        provider
                            .integer("api_key_count")?
                            .saturating_sub(deleted_count)
                            .max(0),
                    ),
                );
                provider.insert(
                    "invalid_api_key_count",
                    Field::I64(
                        provider
                            .integer("invalid_api_key_count")?
                            .saturating_sub(deleted_invalid_count)
                            .max(0),
                    ),
                );
                exhausted
            }
            ProviderDeletionPhase::ApiKeyAvailability => {
                let rows = transaction.provider_api_key_availability_rows_window(&id, row_limit)?;
                let exhausted = rows.len() <= PROVIDER_DELETE_BATCH_SIZE;
                for (index, _) in rows.into_iter().take(PROVIDER_DELETE_BATCH_SIZE) {
                    transaction.delete_provider_api_key_availability_row(&index)?;
                }
                exhausted
            }
            ProviderDeletionPhase::ApiKeyCreated => {
                let rows = transaction.provider_api_key_created_rows_window(&id, row_limit)?;
                let exhausted = rows.len() <= PROVIDER_DELETE_BATCH_SIZE;
                for (index, _) in rows.into_iter().take(PROVIDER_DELETE_BATCH_SIZE) {
                    transaction.delete_provider_api_key_created_row(&index)?;
                }
                exhausted
            }
            ProviderDeletionPhase::Models => {
                let rows = transaction.provider_model_rows_page(&id, row_limit)?;
                let exhausted = rows.len() <= PROVIDER_DELETE_BATCH_SIZE;
                for (key, model_record) in rows.into_iter().take(PROVIDER_DELETE_BATCH_SIZE) {
                    if model_record.text("provider_id")? != id {
                        return Err(StorageError::Invalid(
                            "provider model belongs to a different provider".to_owned(),
                        ));
                    }
                    let model = model_record.text("model")?;
                    transaction.delete_provider_model_row(&key)?;
                    transaction.delete_provider_model_index_row(&id, model)?;
                }
                exhausted
            }
            ProviderDeletionPhase::ModelIndexes => {
                let rows = transaction.provider_model_index_rows_window(&id, row_limit)?;
                let exhausted = rows.len() <= PROVIDER_DELETE_BATCH_SIZE;
                for (index, _) in rows.into_iter().take(PROVIDER_DELETE_BATCH_SIZE) {
                    transaction.delete_provider_model_index_key(&index)?;
                }
                exhausted
            }
            ProviderDeletionPhase::RouteTargets => {
                let rows = transaction.provider_route_target_rows_window(&id, row_limit)?;
                let exhausted = rows.len() <= PROVIDER_DELETE_BATCH_SIZE;
                for (index, target_key) in rows.into_iter().take(PROVIDER_DELETE_BATCH_SIZE) {
                    if let Some(target) = transaction.route_target_record(&target_key)?
                        && target.text("provider_id")? == id
                    {
                        transaction.delete_route_target_row(&target_key)?;
                    }
                    transaction.delete_route_target_provider_index_row(&index)?;
                }
                exhausted
            }
            ProviderDeletionPhase::Finish => {
                let name_index = provider_name_index_key(provider.text("name")?, &id)?;
                let model_prefix = provider_model_prefix_value(&provider, &id)?;
                let prefix_index = provider_prefix_index_key(&model_prefix)?;
                if let Some(proxy_id) = provider.optional_text("proxy_id")? {
                    transaction.delete_proxy_provider_index_row(proxy_id, &id)?;
                }
                transaction.delete_provider_name_index(&name_index)?;
                transaction.delete_provider_prefix_index(&prefix_index)?;
                transaction.delete_provider_deletion_index(&id)?;
                transaction.delete_provider_row(&id)?;
                return Ok(ProviderDeletionStep::Complete);
            }
        };

        if transition {
            let next = phase.next();
            provider.insert("deletion_phase", Field::Text(next.as_str().to_owned()));
            if next == ProviderDeletionPhase::Finish {
                // The counters are advisory and may have been stale before a
                // deletion began. All authoritative child/index phases are now
                // drained, so the final record must report no children.
                provider.insert("api_key_count", Field::I64(0));
                provider.insert("invalid_api_key_count", Field::I64(0));
                provider.insert("model_count", Field::I64(0));
            }
        }
        transaction.put_provider(&id, &provider)?;
        Ok(ProviderDeletionStep::InProgress)
    })
    .await
}

/// Starts deletion for every provider whose adapter is no longer registered.
/// Such a provider cannot serve requests, so its routing stops and the recovery
/// worker removes its rows. Pages through providers so the scan stays bounded.
pub(crate) async fn retire_unregistered_provider_adapters(
    db: &crate::infra::storage::Database,
) -> Result<usize, StorageError> {
    let mut retired = 0;
    let mut after: Option<String> = None;
    loop {
        let page_after = after.clone();
        let page = db
            .read(move |transaction| {
                transaction.all_providers_after(page_after.as_deref(), PROVIDER_DELETE_BATCH_SIZE)
            })
            .await?;
        let page_len = page.len();
        let mut stale = Vec::new();
        for (id, record) in &page {
            let adapter_id = record.text("adapter_id")?;
            if crate::provider_adapters::capabilities(adapter_id).is_none() {
                stale.push(id.clone());
            }
        }
        after = page.last().map(|(id, _)| id.clone());
        for id in stale {
            if let MarkProviderDeletion::Pending = mark_provider_deleting(db, id).await? {
                retired += 1;
            }
        }
        if page_len < PROVIDER_DELETE_BATCH_SIZE {
            return Ok(retired);
        }
    }
}

pub(crate) async fn next_provider_deletion(
    db: &crate::infra::storage::Database,
) -> Result<Option<String>, StorageError> {
    db.read(move |transaction| transaction.pending_provider_deletion())
        .await
}

/// Recovers persisted provider deletions after startup and periodically checks
/// for tombstones restored from a backup. The single worker keeps background
/// work bounded; the synchronous admin handler may also advance its own job,
/// but every step re-reads phase and children under the serialized database writer.
pub(crate) async fn provider_deletion_recovery_worker(state: GatewayRuntime) {
    let mut shutdown = state.shutdown_receiver();
    loop {
        let mut retry = false;
        loop {
            if *shutdown.borrow() {
                return;
            }
            let pending = match next_provider_deletion(state.db()).await {
                Ok(pending) => pending,
                Err(error) => {
                    tracing::warn!(%error, "could not scan pending provider deletions; will retry");
                    retry = true;
                    break;
                }
            };
            let Some(id) = pending else {
                break;
            };
            match provider_deletion_step(state.db(), id.clone()).await {
                Ok(ProviderDeletionStep::Complete) => {
                    state.gates.clear_provider_runtime_state(&id).await;
                    tokio::task::yield_now().await;
                }
                Ok(ProviderDeletionStep::InProgress) => tokio::task::yield_now().await,
                Ok(ProviderDeletionStep::NotPending) => tokio::task::yield_now().await,
                Err(error) => {
                    tracing::warn!(%error, provider_id = %id, "provider deletion batch failed; will retry");
                    retry = true;
                    break;
                }
            }
        }
        let delay = if retry {
            PROVIDER_DELETE_RETRY_INTERVAL
        } else {
            PROVIDER_DELETE_RECOVERY_INTERVAL
        };
        tokio::select! {
            _ = shutdown.changed() => return,
            _ = state.provider_deletion_notify().notified() => {},
            _ = tokio::time::sleep(delay) => {},
        }
    }
}

pub(crate) async fn delete_provider(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
) -> ApiResult {
    match mark_provider_deleting(&state.db, id.clone())
        .await
        .map_err(internal)?
    {
        MarkProviderDeletion::Missing => {
            return Err(fail(StatusCode::NOT_FOUND, "provider not found"));
        }
        MarkProviderDeletion::Protected => {
            return Err(fail(
                StatusCode::FORBIDDEN,
                "built-in providers cannot be deleted",
            ));
        }
        MarkProviderDeletion::Pending => {}
    }
    gates.providers.invalidate_provider_usage_cache().await;
    state.provider_deletion_notify.notify_one();
    notify_enabled_provider_count_changed(&state, &gates).await;

    // Keep the existing synchronous endpoint contract. If this handler is
    // cancelled, its current database transaction remains atomic and the detached
    // recovery worker resumes the persisted tombstone.
    while let ProviderDeletionStep::InProgress = provider_deletion_step(&state.db, id.clone())
        .await
        .map_err(internal)?
    {
        tokio::task::yield_now().await;
    }
    gates.clear_provider_runtime_state(&id).await;
    Ok(Json(json!({"ok":true})))
}
