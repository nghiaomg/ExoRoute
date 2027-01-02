//! Rollups against the rows they summarize.

use super::super::rollup::{self};
use super::super::*;
use super::support::*;
use crate::infra::storage::Field;

fn rollup_record(
    id: &str,
    status: i64,
    api_key_id: Option<&str>,
    cost: Option<i64>,
) -> RequestLogRecord {
    RequestLogRecord {
        id: id.to_owned(),
        request_id: format!("request-{id}"),
        route_alias: "default".to_owned(),
        route_id: None,
        provider_id: Some("provider".to_owned()),
        provider_credential_id: None,
        api_key_id: api_key_id.map(str::to_owned),
        model: "provider/model".to_owned(),
        client_protocol: "chat_completions".to_owned(),
        upstream_protocol: Some("chat_completions".to_owned()),
        proxy_id: None,
        status,
        duration_ms: 120,
        input_tokens: Some(1_000),
        output_tokens: Some(100),
        cached_tokens: None,
        cache_input_tokens: None,
        reasoning_effort: None,
        cost_micro_usd: cost,
        error: None,
        first_output_ms: None,
        records_attempt: true,
    }
}

#[tokio::test]
async fn window_rollups_match_minute_buckets_after_expiry() {
    let (database, path) = test_db().await;
    let current = unix_minute();
    let events = (0..9_i64).map(|step| StatisticsEvent {
        api_key_id: "key".to_owned(),
        requested_model: "model".to_owned(),
        minute: current - step * 300,
        succeeded: false,
        duration_ms: 3,
        input_tokens: 0,
        output_tokens: 0,
        cached_tokens: 0,
        cache_input_tokens: 0,
        first_output_ms: None,
    });
    database
        .write(move |transaction| {
            for (window, _) in STATISTICS_RANGES {
                transaction.put(
                    Table::UsageExpiryCursor,
                    &window.to_string(),
                    &cursor_record(current.saturating_sub(2_500), 0, ""),
                )?;
            }
            Ok(())
        })
        .await
        .expect("seed expiry cursors");
    let batch: Vec<TelemetryMessage> = events.map(TelemetryMessage::Statistics).collect();
    store::persist_batch(&database, &batch)
        .await
        .expect("persist statistics");

    let summary = |window: i64| {
        let key = window_key(window, 0, "").expect("summary key");
        let database = &database;
        async move {
            database
                .read(move |transaction| transaction.get::<Record>(Table::UsageWindows, &key))
                .await
                .expect("read summary")
                .map(|record| record_counts(&record).expect("valid counts").requests)
                .unwrap_or(0)
        }
    };
    let before = (
        summary(24 * 60).await,
        summary(7 * 24 * 60).await,
        summary(30 * 24 * 60).await,
    );
    expire_statistics(&database, current).await.expect("expire");
    let after = (
        summary(24 * 60).await,
        summary(7 * 24 * 60).await,
        summary(30 * 24 * 60).await,
    );
    assert_eq!(
        (before, after),
        ((9, 9, 9), (5, 9, 9)),
        "(1d, 7d, 30d) before and after expiry"
    );
    drop(database);
    remove_test_database(&path);
}

/// Attempts of one client request share one history row: a later attempt
/// replaces the outcome, the row keeps its first index entry, and the counter
/// rises once per row, whether the attempts arrive in one batch or several.
#[tokio::test]
async fn attempts_of_one_client_request_share_one_history_row() {
    let (database, path) = test_db().await;
    let request_count = |database: &Database| {
        let database = database.clone();
        async move {
            database
                .read(|transaction| transaction.get::<i64>(Table::Meta, "request_log_count"))
                .await
                .expect("read request log count")
                .unwrap_or(0)
        }
    };
    let rows = |database: &Database| {
        let database = database.clone();
        async move {
            database
                .read(|transaction| transaction.scan_prefix::<Record>(Table::RequestLogs, "", 64))
                .await
                .expect("read request logs")
        }
    };
    let indexes = |database: &Database| {
        let database = database.clone();
        async move {
            database
                .read(|transaction| {
                    transaction.scan_prefix::<String>(Table::RequestLogIndex, "", 64)
                })
                .await
                .expect("read request log index")
        }
    };
    let before = request_count(&database).await;

    let mut failed = history_row("row-one", "coding", Some("provider-a"), None, 502, 5, None);
    failed.error = Some("first attempt failed".to_owned());
    store::persist_batch(&database, &[TelemetryMessage::RequestLog(Box::new(failed))])
        .await
        .expect("persist first attempt");
    let served = history_row("row-one", "coding", Some("provider-b"), None, 200, 40, None);
    store::persist_batch(&database, &[TelemetryMessage::RequestLog(Box::new(served))])
        .await
        .expect("persist second attempt");

    let stored = rows(&database).await;
    assert_eq!(stored.len(), 1, "two attempts are one history row");
    assert_eq!(stored[0].1.integer("status").expect("status"), 200);
    assert_eq!(
        stored[0].1.optional_text("provider_id").expect("provider"),
        Some("provider-b"),
        "the row reports the final attempt"
    );
    assert_eq!(stored[0].1.integer("attempts").expect("attempts"), 2);
    assert_eq!(indexes(&database).await.len(), 1, "one time index entry");
    assert_eq!(request_count(&database).await, before + 1);

    let third = history_row("row-two", "coding", Some("provider-a"), None, 502, 3, None);
    let fourth = history_row("row-two", "coding", None, None, 502, 4, None);
    store::persist_batch(
        &database,
        &[
            TelemetryMessage::RequestLog(Box::new(third)),
            TelemetryMessage::RequestLog(Box::new(fourth)),
        ],
    )
    .await
    .expect("persist a batch of attempts");

    assert_eq!(rows(&database).await.len(), 2, "one row per client request");
    assert_eq!(indexes(&database).await.len(), 2);
    assert_eq!(request_count(&database).await, before + 2);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn retried_request_counts_once_with_its_final_outcome() {
    let (database, path) = test_db().await;
    let telemetry = Telemetry::new(database.clone());
    telemetry.enqueue_request_log(rollup_record("row-retry", 500, None, None));
    telemetry.enqueue_request_log(rollup_record("row-retry", 200, None, None));
    telemetry.flush().await.expect("flush telemetry");

    let snapshot = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("statistics snapshot");
    assert_eq!(snapshot["logged_requests"], 1);
    let statuses = snapshot["statuses"]["rows"]
        .as_array()
        .expect("status rows");
    assert_eq!(statuses.len(), 1);
    assert_eq!(statuses[0]["status"], 200);
    assert_eq!(statuses[0]["requests"], 1);

    remove_test_database(&path);
}

#[tokio::test]
async fn rebuild_attributes_rows_without_a_marker_exactly_once() {
    let (database, path) = test_db().await;
    let telemetry = Telemetry::new(database.clone());
    for id in ["legacy-a", "legacy-b"] {
        telemetry.enqueue_request_log(rollup_record(id, 200, Some("key-rebuild"), Some(500)));
    }
    telemetry.flush().await.expect("flush telemetry");

    // Rows from before rollups existed: no rollups, no marker, rebuild pending.
    database
        .write(|transaction| {
            for table in [
                Table::UsageMinutes,
                Table::UsageWindows,
                Table::UsageSeriesMinutes,
                Table::StatisticsIndex,
            ] {
                transaction.clear(table)?;
            }
            let mut state = transaction
                .get::<Record>(Table::StatisticsState, "singleton")?
                .ok_or_else(|| StorageError::Invalid("statistics state missing".to_owned()))?;
            state.insert("rollup_ready", Field::Bool(false));
            transaction.put(Table::StatisticsState, "singleton", &state)?;
            for (id, mut record) in
                transaction.scan_prefix::<Record>(Table::RequestLogs, "", 100)?
            {
                record.fields.remove(rollup::ROW_MINUTE_FIELD);
                transaction.put(Table::RequestLogs, &id, &record)?;
            }
            Ok(())
        })
        .await
        .expect("simulate legacy rows");

    // A row written while the rebuild is pending is attributed when stored.
    telemetry.enqueue_request_log(rollup_record("fresh", 200, Some("key-rebuild"), Some(500)));
    telemetry.flush().await.expect("flush telemetry");

    rollup::rebuild_rollups(&database, unix_minute())
        .await
        .expect("rebuild rollups");
    rollup::rebuild_rollups(&database, unix_minute())
        .await
        .expect("second rebuild call");

    let snapshot = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("statistics snapshot");
    assert_eq!(snapshot["history_rollups_ready"], true);
    assert_eq!(snapshot["logged_requests"], 3);

    let key = api_key_statistics_snapshot(&database, "key-rebuild", "1d", 1440, &telemetry)
        .await
        .expect("api key statistics snapshot");
    assert_eq!(key["logged_requests"], 3);
    assert_eq!(key["cost"]["cost_reported_micro_usd"], 1_500);

    remove_test_database(&path);
}

#[tokio::test]
async fn expiry_drops_a_row_only_from_the_windows_it_passes() {
    let (database, path) = test_db().await;
    let telemetry = Telemetry::new(database.clone());
    maintenance::clear_history_in_database(&database)
        .await
        .expect("reset statistics cursors");
    let now = unix_minute();
    telemetry.enqueue_request_log(rollup_record("expiry-row", 200, None, None));
    telemetry.flush().await.expect("flush telemetry");

    // One day later the 1d window has passed this minute; 7d and 30d have not.
    expire_statistics(&database, now + 1_441)
        .await
        .expect("expire statistics");

    let daily = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("daily statistics");
    let weekly = statistics_snapshot(&database, "7d", 10_080, &telemetry)
        .await
        .expect("weekly statistics");
    assert_eq!(daily["logged_requests"], 0);
    assert_eq!(weekly["logged_requests"], 1);

    remove_test_database(&path);
}

#[tokio::test]
async fn budget_spend_point_read_matches_the_history_scan() {
    use super::super::history::{history_cutoff, scan_history, series_spec};

    let (database, path) = test_db().await;
    let telemetry = Telemetry::new(database.clone());
    for (id, cost) in [
        ("spend-a", Some(1_200)),
        ("spend-b", Some(300)),
        ("spend-c", None),
    ] {
        telemetry.enqueue_request_log(rollup_record(id, 200, Some("key-budget"), cost));
    }
    telemetry.flush().await.expect("flush telemetry");

    let spent =
        crate::infra::db::api_keys::api_key_spent_cost_checked(&database, &telemetry, "key-budget")
            .await
            .expect("budget spend");
    let scan = database
        .read(|transaction| {
            scan_history(
                transaction,
                history_cutoff(43_200),
                Some("key-budget"),
                series_spec(43_200),
            )
        })
        .await
        .expect("history scan");

    assert_eq!(spent, 1_500);
    assert_eq!(scan.cost["cost_reported_micro_usd"], 1_500);
    assert_eq!(scan.logged_requests, 3);

    remove_test_database(&path);
}

#[tokio::test]
async fn api_key_list_metrics_from_rollups_match_the_row_scan() {
    let (database, path) = test_db().await;
    let telemetry = Telemetry::new(database.clone());
    for (id, status, cost) in [
        ("m-a", 200, Some(700)),
        ("m-b", 500, None),
        ("m-c", 200, Some(100)),
    ] {
        telemetry.enqueue_request_log(rollup_record(id, status, Some("key-metrics"), cost));
    }
    telemetry.flush().await.expect("flush telemetry");
    let ids = vec!["key-metrics".to_owned()];

    let from_rollups = api_key_history_metrics(&database, &ids, 1440)
        .await
        .expect("rollup metrics");
    database
        .write(|transaction| {
            let mut state = transaction
                .get::<Record>(Table::StatisticsState, "singleton")?
                .ok_or_else(|| StorageError::Invalid("statistics state missing".to_owned()))?;
            state.insert("rollup_ready", Field::Bool(false));
            transaction.put(Table::StatisticsState, "singleton", &state)
        })
        .await
        .expect("mark rollups pending");
    let from_scan = api_key_history_metrics(&database, &ids, 1440)
        .await
        .expect("scan metrics");

    let rolled = from_rollups["key-metrics"];
    let scanned = from_scan["key-metrics"];
    let fields = |m: crate::infra::telemetry::api_key_metrics::ApiKeyHistoryMetrics| {
        (
            m.requests,
            m.successes,
            m.failures,
            m.input_tokens,
            m.output_tokens,
            m.cached_tokens,
            m.cache_write_tokens,
            m.latency_ms,
            m.known_cost_micro_usd,
            m.cost_events,
            m.missing_cost_events,
        )
    };
    assert_eq!(fields(rolled), fields(scanned));
    assert_eq!(rolled.requests, 3);
    assert_eq!(rolled.failures, 1);
    assert_eq!(rolled.known_cost_micro_usd, 800);
    assert_eq!(rolled.missing_cost_events, 1);

    remove_test_database(&path);
}

#[tokio::test]
async fn a_failed_over_request_keeps_each_attempt_and_no_summary() {
    let (database, path) = test_db().await;
    let mut failed = rollup_record("row-trail", 502, None, None);
    failed.provider_id = Some("provider-a".to_owned());
    failed.duration_ms = 30;
    failed.error = Some("x".repeat(1_000));
    let mut served = rollup_record("row-trail", 200, None, None);
    served.provider_id = Some("provider-b".to_owned());
    served.duration_ms = 90;
    served.first_output_ms = Some(70);
    let mut summary = rollup_record("row-trail", 200, None, None);
    summary.duration_ms = 95;
    summary.records_attempt = false;
    for record in [failed, served, summary] {
        store::persist_batch(&database, &[TelemetryMessage::RequestLog(Box::new(record))])
            .await
            .expect("persist attempt");
    }

    let row = database
        .read(|transaction| transaction.get::<Record>(Table::RequestLogs, "row-trail"))
        .await
        .expect("read row")
        .expect("row exists");
    let trail = attempt_log(&row).expect("valid attempt log");
    let seen: Vec<_> = trail
        .iter()
        .map(|entry| {
            (
                entry.provider_id.as_deref(),
                entry.status,
                entry.at_ms,
                entry.error.as_ref().map(String::len),
            )
        })
        .collect();
    assert_eq!(
        seen,
        vec![
            (Some("provider-a"), 502, 30, Some(256)),
            (Some("provider-b"), 200, 90, None),
        ]
    );
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn a_single_attempt_stores_no_attempt_log() {
    let (database, path) = test_db().await;
    let record = rollup_record("row-single", 200, None, None);
    store::persist_batch(&database, &[TelemetryMessage::RequestLog(Box::new(record))])
        .await
        .expect("persist");
    let row = database
        .read(|transaction| transaction.get::<Record>(Table::RequestLogs, "row-single"))
        .await
        .expect("read row")
        .expect("row exists");
    assert!(row.field("attempt_log").is_none());
    drop(database);
    remove_test_database(&path);
}
