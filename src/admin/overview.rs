//! Dashboard overview counters and the aggregate dashboard payload.
//!
//! Totals come from meta counters maintained beside the rows they count, so
//! reading the overview never scans an index. A counter that predates its
//! seeding (legacy installs, tests that seed rows directly) is rebuilt from
//! the primary table in the same read and written back before the snapshot
//! is composed, so the count is exact without a per-request scan.

use super::errors::{ApiResult, internal};
use crate::infra::db::proxies::{ENABLED_PROXY_COUNT, MetaCounterStore, PROXY_COUNT};
use crate::infra::db::stores::{API_KEY_COUNT, COMBO_COUNT, ENABLED_API_KEY_COUNT};
use crate::infra::storage::Table;
use crate::infra::telemetry::Telemetry;
use crate::state::{AdminRuntime, ProcessStats};
use axum::{Json, extract::State};
use serde_json::{Value, json};

/// Page size for the one-time counter rebuild cursor walk. The walk only
/// runs while a counter is missing; steady-state reads are single gets.
const COUNTER_REBUILD_PAGE: usize = 512;

struct OverviewCounts {
    providers: i64,
    api_keys: i64,
    enabled_api_keys: i64,
    combos: i64,
    proxies: i64,
    enabled_proxies: i64,
    requests: i64,
}

/// Reads one counter, rebuilding it from `table` when it has never been
/// seeded. `enabled_field`, when set, also counts rows whose `enabled`
/// field is true and writes that sibling counter back.
fn counter_or_rebuild(
    transaction: &mut crate::infra::storage::WriteTxn<'_, '_>,
    key: &str,
    table: Table,
    enabled_field: Option<(&str, &str)>,
) -> Result<i64, crate::infra::storage::StorageError> {
    use crate::infra::storage::Record;
    if let Some(value) = transaction.meta_counter(key)? {
        return Ok(value.max(0));
    }
    let mut total: i64 = 0;
    let mut enabled_total: i64 = 0;
    let mut after: Option<String> = None;
    loop {
        let page = transaction.scan_prefix_after::<Record>(
            table,
            "",
            after.as_deref(),
            COUNTER_REBUILD_PAGE,
        )?;
        if page.is_empty() {
            break;
        }
        let page_len = page.len();
        for (id, record) in &page {
            total = total.saturating_add(1);
            if let Some((field, _)) = enabled_field
                && record.boolean(field).unwrap_or(false)
            {
                enabled_total = enabled_total.saturating_add(1);
            }
            let _ = id;
        }
        after = page.last().map(|(id, _)| id.clone());
        if page_len < COUNTER_REBUILD_PAGE {
            break;
        }
    }
    transaction.put_meta_counter(key, total)?;
    if let Some((_, sibling)) = enabled_field {
        transaction.put_meta_counter(sibling, enabled_total)?;
    }
    Ok(total)
}

/// Aggregate payload for the dashboard home: one bounded round trip instead
/// of the old overview + statistics + requests + settings + providers +
/// combos + proxies + per-provider quota fan-out. Every section arrives
/// together, so the page never renders a half-loaded empty state.
pub(crate) async fn dashboard(
    State(state): State<crate::state::AppState>,
    axum::extract::Query(query): axum::extract::Query<DashboardQuery>,
) -> ApiResult {
    use crate::infra::db::stores::ProviderReadStore;
    use crate::infra::storage::Table;
    let (range, minutes) = match query.range.as_deref() {
        Some("7d") => ("7d", 7 * 24 * 60),
        Some("30d") => ("30d", 30 * 24 * 60),
        _ => ("1d", 24 * 60),
    };
    let counts = state
        .db()
        .write(|transaction| {
            let combos = counter_or_rebuild(transaction, COMBO_COUNT, Table::Routes, None)?;
            transaction.put_meta_counter("route_count", combos)?;
            Ok(OverviewCounts {
                providers: counter_or_rebuild(
                    transaction,
                    "provider_count",
                    Table::Providers,
                    None,
                )?,
                api_keys: counter_or_rebuild(
                    transaction,
                    API_KEY_COUNT,
                    Table::ApiKeys,
                    Some(("enabled", ENABLED_API_KEY_COUNT)),
                )?,
                enabled_api_keys: transaction
                    .meta_counter(ENABLED_API_KEY_COUNT)?
                    .unwrap_or(0)
                    .max(0),
                combos,
                proxies: counter_or_rebuild(
                    transaction,
                    PROXY_COUNT,
                    Table::Proxies,
                    Some(("enabled", ENABLED_PROXY_COUNT)),
                )?,
                enabled_proxies: transaction
                    .meta_counter(ENABLED_PROXY_COUNT)?
                    .unwrap_or(0)
                    .max(0),
                requests: transaction
                    .meta_counter("request_log_count")?
                    .unwrap_or(0)
                    .max(0),
            })
        })
        .await
        .map_err(internal)?;
    let statistics =
        crate::infra::telemetry::statistics_snapshot(state.db(), range, minutes, state.telemetry())
            .await
            .map_err(internal)?;
    let recent = super::request_logs::recent_requests_page(state.db(), 50)
        .await
        .map_err(internal)?;
    let providers = state
        .db()
        .read(|transaction| {
            let mut rows = Vec::new();
            let mut after: Option<String> = None;
            loop {
                let page = transaction.all_providers_after(after.as_deref(), 256)?;
                if page.is_empty() {
                    break;
                }
                let page_len = page.len();
                for (id, record) in page {
                    rows.push(json!({
                        "id": id,
                        "name": record.optional_text("name").ok().flatten().map(str::to_owned),
                        "enabled": record.boolean("enabled").unwrap_or(false),
                        "invalid_api_key_count": record.optional_integer("invalid_api_key_count").ok().flatten().unwrap_or(0).max(0),
                    }));
                }
                after = rows.last().and_then(|row| row["id"].as_str()).map(str::to_owned);
                if page_len < 256 {
                    break;
                }
            }
            Ok::<_, crate::infra::storage::StorageError>(rows)
        })
        .await
        .map_err(internal)?;
    // Combo display names only for the routes the statistics breakdown
    // actually shows. The old payload walked the whole name index on every
    // refresh; the breakdown is already bounded (history scan caps), so this
    // is at most one point-get per displayed row instead of a full scan.
    let combo_names = {
        use crate::infra::db::stores::RouteStore;
        let mut route_ids: Vec<String> = Vec::new();
        if let Some(rows) = statistics["route_breakdown"].as_array() {
            for row in rows {
                if let Some(id) = row["route_id"].as_str().filter(|id| !id.is_empty())
                    && !route_ids.iter().any(|seen| seen == id)
                {
                    route_ids.push(id.to_owned());
                }
            }
        }
        state
            .db()
            .read(move |transaction| {
                let mut names = Vec::with_capacity(route_ids.len());
                for id in &route_ids {
                    if let Some(record) = transaction.route_record(id)? {
                        if let Some(name) = record.optional_text("name").ok().flatten() {
                            names.push(json!({"id": id, "name": name}));
                        }
                    }
                }
                Ok::<_, crate::infra::storage::StorageError>(names)
            })
            .await
            .map_err(internal)?
    };
    let stored_auth = crate::infra::db::has_admin_auth(state.db())
        .await
        .map_err(internal)?;
    let must_change_password = crate::infra::db::admin_password_change_required(state.db())
        .await
        .map_err(internal)?
        .unwrap_or(false);
    let operational = state.operational_settings().settings;
    let database_file_name = state
        .config()
        .database_path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "exoroute.lmdb".to_owned());
    Ok(Json(json!({
        "overview": {
            "provider_count": counts.providers,
            "api_key_count": counts.api_keys,
            "enabled_api_key_count": counts.enabled_api_keys,
            "combo_count": counts.combos,
            "route_count": counts.combos,
            "proxy_count": counts.proxies,
            "enabled_proxy_count": counts.enabled_proxies,
            "request_count": counts.requests,
            "dropped_request_logs": state.telemetry().drop_counters().request_logs(),
            "uptime_seconds": state.process().uptime_seconds(),
        },
        "statistics": statistics,
        "recent_requests": recent,
        "providers": providers,
        "combo_names": combo_names,
        "settings": {
            "host": state.config().bind.ip().to_string(),
            "port": state.config().bind.port(),
            "database_path": database_file_name,
            "admin_password_configured": stored_auth,
            "must_change_password": must_change_password,
            "master_key_configured": state.config().master_key.is_some(),
            "connect_timeout_ms": operational.connect_timeout.as_millis(),
            "request_timeout_ms": operational.request_timeout.as_millis(),
            "circuit_breaker_enabled": operational.circuit_breaker_enabled,
        },
    })))
}

#[derive(Debug, serde::Deserialize, Default)]
pub(crate) struct DashboardQuery {
    range: Option<String>,
}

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
    let counts = admin
        .db
        .write(|transaction| {
            // Combo totals twin: `combo_count` is the current key, `route_count`
            // the legacy one. Rebuild writes both so either reader is exact.
            let combos = counter_or_rebuild(transaction, COMBO_COUNT, Table::Routes, None)?;
            transaction.put_meta_counter("route_count", combos)?;
            Ok(OverviewCounts {
                providers: counter_or_rebuild(
                    transaction,
                    "provider_count",
                    Table::Providers,
                    None,
                )?,
                api_keys: counter_or_rebuild(
                    transaction,
                    API_KEY_COUNT,
                    Table::ApiKeys,
                    Some(("enabled", ENABLED_API_KEY_COUNT)),
                )?,
                enabled_api_keys: transaction
                    .meta_counter(ENABLED_API_KEY_COUNT)?
                    .unwrap_or(0)
                    .max(0),
                combos,
                proxies: counter_or_rebuild(
                    transaction,
                    PROXY_COUNT,
                    Table::Proxies,
                    Some(("enabled", ENABLED_PROXY_COUNT)),
                )?,
                enabled_proxies: transaction
                    .meta_counter(ENABLED_PROXY_COUNT)?
                    .unwrap_or(0)
                    .max(0),
                requests: transaction
                    .meta_counter("request_log_count")?
                    .unwrap_or(0)
                    .max(0),
            })
        })
        .await
        .map_err(internal)?;
    Ok(
        json!({"provider_count":counts.providers,"api_key_count":counts.api_keys,"enabled_api_key_count":counts.enabled_api_keys,"combo_count":counts.combos,"route_count":counts.combos,"proxy_count":counts.proxies,"enabled_proxy_count":counts.enabled_proxies,"request_count":counts.requests,"dropped_request_logs":telemetry.drop_counters().request_logs(),"uptime_seconds":process.uptime_seconds()}),
    )
}

#[cfg(test)]
mod tests {
    use super::{DashboardQuery, dashboard, overview};
    use crate::{
        infra::storage::{Field, Record, Table, WriteTxn},
        state::AppState,
        support::test_support::TestDatabase,
    };
    use axum::Json;
    use axum::extract::State as AxumState;

    #[tokio::test]
    async fn overview_counts_indexed_combos_when_route_metadata_is_stale() {
        // Name-index rows without primary route records are stale metadata:
        // the counter rebuild walks the Routes table, so orphaned index
        // entries must not inflate the total. The old index-scan read
        // counted them; the counter read must not.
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

        assert_eq!(body["combo_count"], 0);
        assert_eq!(body["route_count"], 0);
    }

    /// Seeding primary rows directly bypasses the counter maintenance in the
    /// create paths, so the first read rebuilds each missing counter from
    /// its table. This guards the rebuild against the old 10,000 ceiling:
    /// 10,001 rows must count exactly, not error.
    #[tokio::test]
    async fn overview_counts_beyond_ten_thousand_rows() {
        let database = TestDatabase::open().await;
        const ROWS: usize = 10_001;
        database
            .db
            .write(|transaction: &mut WriteTxn<'_, '_>| {
                for index in 0..ROWS {
                    let id = format!("key-{index:05}");
                    let record = Record::new()
                        .with("id", Field::Text(id.clone()))
                        .with("name", Field::Text(id.clone()))
                        .with("enabled", Field::Bool(index % 2 == 0))
                        .with("created_at", Field::Text("2026-01-01 00:00:00".to_owned()));
                    transaction.put(Table::ApiKeys, &id, &record)?;
                    let route_id = format!("combo-{index:05}");
                    let route = Record::new()
                        .with("id", Field::Text(route_id.clone()))
                        .with("name", Field::Text(route_id.clone()))
                        .with("enabled", Field::Bool(true));
                    transaction.put(Table::Routes, &route_id, &route)?;
                    let proxy_id = format!("proxy-{index:05}");
                    let proxy = Record::new()
                        .with("id", Field::Text(proxy_id.clone()))
                        .with("enabled", Field::Bool(index % 3 == 0));
                    transaction.put(Table::Proxies, &proxy_id, &proxy)?;
                }
                Ok(())
            })
            .await
            .expect("seed 10,001 rows per family");

        let state = AppState::new(database.config(), database.db.clone());
        let Json(body) = overview(
            AxumState(state.admin.clone()),
            AxumState(state.telemetry().clone()),
            AxumState(state.process().clone()),
        )
        .await
        .expect("overview responds past the old ceiling");

        assert_eq!(body["api_key_count"], ROWS as i64);
        assert_eq!(body["enabled_api_key_count"], 5_001);
        assert_eq!(body["combo_count"], ROWS as i64);
        assert_eq!(body["route_count"], ROWS as i64);
        assert_eq!(body["proxy_count"], ROWS as i64);
        assert_eq!(body["enabled_proxy_count"], 3_334);
    }

    #[tokio::test]
    async fn dashboard_payload_carries_every_section() {
        let database = TestDatabase::open().await;
        database
            .db
            .write(|transaction: &mut WriteTxn<'_, '_>| {
                let provider = Record::new()
                    .with("id", Field::Text("prov-1".to_owned()))
                    .with("name", Field::Text("Provider One".to_owned()))
                    .with("enabled", Field::Bool(true))
                    .with("invalid_api_key_count", Field::I64(2));
                transaction.put(Table::Providers, "prov-1", &provider)?;
                let route = Record::new()
                    .with("id", Field::Text("combo-1".to_owned()))
                    .with("name", Field::Text("Combo One".to_owned()))
                    .with("enabled", Field::Bool(true));
                transaction.put(Table::Routes, "combo-1", &route)?;
                let index_key = format!("name/{}\u{1}{}", "Combo One", "combo-1");
                transaction.put(Table::RouteNameIndex, &index_key, &"combo-1".to_owned())?;
                Ok(())
            })
            .await
            .expect("seed provider and combo");

        let state = AppState::new(database.config(), database.db.clone());
        let Json(body) = dashboard(
            AxumState(state),
            axum::extract::Query(DashboardQuery { range: None }),
        )
        .await
        .expect("dashboard responds");

        assert_eq!(body["overview"]["provider_count"], 1);
        assert_eq!(body["overview"]["combo_count"], 1);
        assert_eq!(body["statistics"]["range"], "1d");
        assert!(body["statistics"]["providers"].is_object());
        assert!(body["recent_requests"].is_array());
        assert_eq!(body["providers"][0]["id"], "prov-1");
        assert_eq!(body["providers"][0]["invalid_api_key_count"], 2);
        // combo_names only carries display names for routes present in the
        // statistics route breakdown. A combo with no traffic in the window
        // is absent, which is exactly the bounded behavior wanted.
        assert!(body["combo_names"].as_array().is_some());
        assert_eq!(body["settings"]["port"], 8686);
    }
}
