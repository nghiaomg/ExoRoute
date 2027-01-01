//! Dashboard overview counters.
//!
//! Reads provider/combo/request totals in a single bounded transaction so
//! the overview card never issues per-table fan-out.

use super::errors::{ApiResult, internal};
use crate::infra::db::proxies::MetaCounterStore;
use crate::infra::db::stores::{ApiKeyStore, RouteStore};
use crate::infra::telemetry::Telemetry;
use crate::state::{AdminRuntime, ProcessStats};
use axum::{Json, extract::State};
use serde_json::{Value, json};

pub(crate) const MAX_OVERVIEW_COMBO_COUNT: usize = 10_000;

pub(crate) async fn overview(
    State(admin): State<AdminRuntime>,
    State(telemetry): State<Telemetry>,
    State(process): State<ProcessStats>,
) -> ApiResult {
    Ok(Json(overview_snapshot(&admin, &telemetry, &process).await?))
}

pub(super) async fn overview_snapshot(
    admin: &AdminRuntime,
    telemetry: &Telemetry,
    process: &ProcessStats,
) -> Result<Value, (axum::http::StatusCode, Json<Value>)> {
    let (providers, api_keys, enabled_api_keys, combos, requests) = admin
        .db
        .read(|transaction| {
            let combo_indexes =
                transaction.route_name_index_page(MAX_OVERVIEW_COMBO_COUNT.saturating_add(1))?;
            if combo_indexes.len() > MAX_OVERVIEW_COMBO_COUNT {
                return Err(crate::infra::storage::StorageError::Busy);
            }
            let combo_count = i64::try_from(combo_indexes.len()).map_err(|_| {
                crate::infra::storage::StorageError::Invalid(
                    "combo count is outside the supported range".to_owned(),
                )
            })?;
            let api_key_indexes = transaction
                .api_key_created_index_page(MAX_OVERVIEW_COMBO_COUNT.saturating_add(1))?;
            if api_key_indexes.len() > MAX_OVERVIEW_COMBO_COUNT {
                return Err(crate::infra::storage::StorageError::Busy);
            }
            let api_key_count = i64::try_from(api_key_indexes.len()).map_err(|_| {
                crate::infra::storage::StorageError::Invalid(
                    "api key count is outside the supported range".to_owned(),
                )
            })?;
            // Enabled-key total for the Help health card: count from the same
            // bounded index scan instead of shipping every key row to the UI.
            let mut enabled_api_key_count: i64 = 0;
            for (_, id) in &api_key_indexes {
                if let Some(record) = transaction.api_key_record(id)?
                    && record.boolean("enabled").unwrap_or(false)
                {
                    enabled_api_key_count = enabled_api_key_count.saturating_add(1);
                }
            }
            Ok((
                transaction.meta_counter("provider_count")?.unwrap_or(0),
                api_key_count,
                enabled_api_key_count,
                combo_count,
                transaction.meta_counter("request_log_count")?.unwrap_or(0),
            ))
        })
        .await
        .map_err(internal)?;
    Ok(
        json!({"provider_count":providers,"api_key_count":api_keys,"enabled_api_key_count":enabled_api_keys,"combo_count":combos,"route_count":combos,"request_count":requests,"dropped_request_logs":telemetry.drop_counters().request_logs(),"uptime_seconds":process.uptime_seconds(),"storage_healthy":admin.db.is_healthy()}),
    )
}

#[cfg(test)]
mod tests {
    use super::overview;
    use crate::{
        infra::storage::{Table, WriteTxn},
        state::AppState,
        support::test_support::TestDatabase,
    };
    use axum::Json;
    use axum::extract::State as AxumState;

    #[tokio::test]
    async fn overview_counts_indexed_combos_when_route_metadata_is_stale() {
        let database = TestDatabase::open().await;
        database
            .db
            .write(|transaction: &mut WriteTxn<'_, '_>| {
                for (id, name) in [("combo-1", "First combo"), ("combo-2", "Second combo")] {
                    let index_key = format!("name/{name}\u{1}{id}");
                    transaction.put(Table::RouteNameIndex, &index_key, &id.to_owned())?;
                }
                Ok(())
            })
            .await
            .expect("seed indexed combos");

        let state = AppState::new(database.config(), database.db.clone());
        let Json(body) = overview(
            AxumState(state.admin.clone()),
            AxumState(state.telemetry().clone()),
            AxumState(state.process().clone()),
        )
        .await
        .expect("overview responds");

        assert_eq!(body["combo_count"], 2);
        assert_eq!(body["route_count"], 2);
    }
}
