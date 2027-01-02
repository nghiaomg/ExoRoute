//! Tests for the telemetry aggregation pipeline.

use super::*;

use super::rollup::{self, KIND_API_KEY_ROWS, KIND_ROWS};
use crate::infra::storage::{Field, WriteTxn};
use crate::infra::telemetry::store::provider_usage_key;
use std::fs;

/// Remove a test database file and its WAL sidecars. The path is a file in the
/// temporary directory, so only those three files are touched.
fn remove_test_database(path: &std::path::Path) {
    for suffix in ["", "-wal", "-shm"] {
        let mut file = path.as_os_str().to_owned();
        file.push(suffix);
        let _ = fs::remove_file(file);
    }
}

async fn test_db() -> (Database, std::path::PathBuf) {
    let path = std::env::temp_dir().join(format!("exoroute-telemetry-{}", uuid::Uuid::new_v4()));
    let database = db::connect(&path).await.expect("open test database");
    (database, path)
}

fn api_key_record(id: &str) -> Record {
    Record::new()
        .with("id", Field::Text(id.to_owned()))
        .with("name", Field::Text(id.to_owned()))
        .with("request_count", Field::I64(0))
        .with("request_count_generation", Field::I64(0))
}

#[tokio::test]
async fn shutdown_flush_still_applies_queued_events() {
    let (database, path) = test_db().await;
    database
        .write(|transaction| {
            transaction.put(
                Table::ApiKeys,
                "key-shutdown",
                &api_key_record("Key Shutdown"),
            )
        })
        .await
        .expect("seed API key");
    let telemetry = Telemetry::new(database.clone());
    telemetry.record_api_key_usage("key-shutdown".to_owned());
    telemetry
        .shutdown(Duration::from_secs(2))
        .await
        .expect("bounded shutdown drain");

    let api_key = database
        .read(|transaction| transaction.get::<Record>(Table::ApiKeys, "key-shutdown"))
        .await
        .expect("read API key")
        .expect("stored API key");
    assert_eq!(api_key.integer("request_count").unwrap(), 1);
    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn shutdown_reports_a_stuck_writer_within_its_budget() {
    let (database, path) = test_db().await;
    let telemetry = Telemetry::new(database.clone());

    // Hold the single database writer so the telemetry writer cannot answer the
    // flush. This is exactly the shutdown case the budget exists for: the
    // database is still committing while the process wants to exit.
    let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
    let (entered_sender, mut entered_receiver) = tokio::sync::mpsc::channel(1);
    let blocker = tokio::spawn({
        let database = database.clone();
        let barrier = barrier.clone();
        async move {
            database
                .write(move |_| {
                    entered_sender.blocking_send(()).map_err(|_| {
                        StorageError::Task("test entry signal was closed".to_owned())
                    })?;
                    barrier.wait();
                    Ok(())
                })
                .await
        }
    });
    entered_receiver
        .recv()
        .await
        .expect("blocking write entered");

    telemetry.record_api_key_usage("key-stuck".to_owned());
    let error = telemetry
        .shutdown(Duration::from_millis(700))
        .await
        .expect_err("a stuck writer cannot drain inside the budget");
    assert!(
        error.contains("bounded drain"),
        "shutdown reported an unexpected error: {error}"
    );

    let release = barrier.clone();
    tokio::task::spawn_blocking(move || release.wait())
        .await
        .expect("release the held database writer");
    blocker
        .await
        .expect("join blocker")
        .expect("write completes");
    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn telemetry_persists_log_usage_and_statistics_in_one_backend() {
    let (database, path) = test_db().await;
    database
        .write(|transaction| transaction.put(Table::ApiKeys, "key-1", &api_key_record("Key One")))
        .await
        .expect("seed API key");
    let telemetry = Telemetry::new(database.clone());
    let analytics = telemetry.start_request("key-1".to_owned());
    analytics.set_requested_model(Some("provider/model"));
    analytics.set_token_usage(Some(10), Some(4));
    analytics.set_cached_token_usage(Some(6), Some(10));
    analytics.finish(true);
    telemetry.record_api_key_usage("key-1".to_owned());
    telemetry.enqueue_request_log(RequestLogRecord {
        id: "log-1".to_owned(),
        request_id: "request-1".to_owned(),
        route_alias: "default".to_owned(),
        route_id: None,
        provider_id: Some("provider".to_owned()),
        provider_credential_id: Some("credential-1".to_owned()),
        api_key_id: Some("key-1".to_owned()),
        model: "provider/model".to_owned(),
        client_protocol: "chat_completions".to_owned(),
        upstream_protocol: Some("chat_completions".to_owned()),
        proxy_id: None,
        status: 200,
        duration_ms: 12,
        input_tokens: Some(10),
        output_tokens: Some(4),
        cached_tokens: Some(6),
        cache_input_tokens: Some(10),
        reasoning_effort: Some("high".to_owned()),
        cost_micro_usd: Some(125_000),
        error: None,
    });
    telemetry.flush().await.expect("flush telemetry");

    let log = database
        .read(|transaction| transaction.get::<Record>(Table::RequestLogs, "log-1"))
        .await
        .expect("read request log")
        .expect("stored request log");
    assert_eq!(log.text("id").unwrap(), "log-1");
    assert_eq!(log.text("request_id").unwrap(), "request-1");
    assert_eq!(log.text("reasoning_effort").unwrap(), "high");
    let previous =
        crate::infra::storage::Record::new().with("id", Field::Text("old-log".to_owned()));
    assert_eq!(previous.optional_text("reasoning_effort").unwrap(), None);
    let api_key = database
        .read(|transaction| transaction.get::<Record>(Table::ApiKeys, "key-1"))
        .await
        .expect("read API key")
        .expect("stored API key");
    assert_eq!(api_key.integer("request_count").unwrap(), 1);
    let snapshot = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("statistics snapshot");
    assert_eq!(snapshot["total_requests"], 1);
    assert_eq!(snapshot["logged_requests"], 1);
    assert_eq!(
        snapshot["model_breakdown_incomplete"], false,
        "a request that is in history keeps the breakdown complete"
    );
    assert_eq!(snapshot["input_tokens"], 10);
    assert_eq!(snapshot["cached_tokens"], 6);
    assert_eq!(snapshot["cache_ratio"], 60.0);
    assert_eq!(snapshot["api_keys"]["top"][0]["label"], "Key One");
    assert_eq!(snapshot["model_breakdown"][0]["model"], "provider/model");
    assert_eq!(snapshot["model_breakdown"][0]["provider"], "provider");
    assert_eq!(snapshot["model_breakdown"][0]["input_tokens"], 10);
    assert_eq!(snapshot["model_breakdown"][0]["output_tokens"], 4);
    assert_eq!(snapshot["model_breakdown"][0]["cache_hit_rate"], 60.0);
    assert_eq!(snapshot["model_breakdown"][0]["successes"], 1);
    assert_eq!(snapshot["model_breakdown"][0]["success_rate"], 100.0);
    let key_snapshot = api_key_statistics_snapshot(&database, "key-1", "1d", 1440, &telemetry)
        .await
        .expect("API key statistics snapshot");
    assert_eq!(key_snapshot["api_key_id"], "key-1");
    assert_eq!(key_snapshot["api_key_name"], "Key One");
    assert_eq!(key_snapshot["total_requests"], 1);
    assert_eq!(key_snapshot["input_tokens"], 10);
    assert_eq!(key_snapshot["cached_tokens"], 6);
    assert_eq!(key_snapshot["models"]["top"][0]["id"], "provider/model");
    assert_eq!(key_snapshot["successes"], 1);
    assert_eq!(key_snapshot["success_rate"], 100.0);
    assert_eq!(key_snapshot["output_tokens"], 4);
    assert_eq!(key_snapshot["model_breakdown"][0]["provider"], "provider");
    assert_eq!(key_snapshot["model_breakdown"][0]["requests"], 1);
    database
        .write(|transaction| transaction.put(Table::ApiKeys, "key-2", &api_key_record("Key Two")))
        .await
        .expect("seed second API key");
    let empty_snapshot = api_key_statistics_snapshot(&database, "key-2", "1d", 1440, &telemetry)
        .await
        .expect("unused API key statistics snapshot");
    assert_eq!(empty_snapshot["total_requests"], 0);
    assert!(
        empty_snapshot["models"]["top"]
            .as_array()
            .is_some_and(Vec::is_empty)
    );
    assert_eq!(empty_snapshot["models"]["others"], 0);
    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn model_breakdown_splits_one_model_by_serving_provider() {
    let (database, path) = test_db().await;
    let telemetry = Telemetry::new(database.clone());
    // Every row calls the same model through the same route alias; only the
    // provider that actually served the request differs. The breakdown has to
    // attribute the usage to that provider instead of collapsing the rows under
    // the alias.
    for (id, provider_id, status, input_tokens) in [
        ("log-provider-a", Some("provider-a"), 200, 10),
        ("log-provider-b", Some("provider-b"), 500, 4),
        ("log-without-provider", None, 500, 2),
    ] {
        telemetry.enqueue_request_log(RequestLogRecord {
            id: id.to_owned(),
            request_id: format!("request-{id}"),
            route_alias: "shared-combo".to_owned(),
            route_id: None,
            provider_id: provider_id.map(str::to_owned),
            provider_credential_id: None,
            api_key_id: None,
            model: "shared/model".to_owned(),
            client_protocol: "chat_completions".to_owned(),
            upstream_protocol: Some("chat_completions".to_owned()),
            proxy_id: None,
            status,
            duration_ms: 12,
            input_tokens: Some(input_tokens),
            output_tokens: Some(1),
            cached_tokens: None,
            cache_input_tokens: None,
            reasoning_effort: None,
            cost_micro_usd: None,
            error: None,
        });
    }
    telemetry.flush().await.expect("flush telemetry");

    let snapshot = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("statistics snapshot");
    let rows = snapshot["model_breakdown"]
        .as_array()
        .expect("model breakdown rows");
    assert_eq!(rows.len(), 3, "each serving provider keeps its own row");
    assert!(
        rows.iter().all(|row| row["model"] == "shared/model"),
        "the rows stay grouped by model"
    );
    let provider_a = rows
        .iter()
        .find(|row| row["provider"] == "provider-a")
        .expect("row for provider A");
    assert_eq!(provider_a["requests"], 1);
    assert_eq!(provider_a["input_tokens"], 10);
    assert_eq!(provider_a["success_rate"], 100.0);
    let provider_b = rows
        .iter()
        .find(|row| row["provider"] == "provider-b")
        .expect("row for provider B");
    assert_eq!(provider_b["requests"], 1);
    assert_eq!(provider_b["input_tokens"], 4);
    assert_eq!(provider_b["success_rate"], 0.0);
    let unknown = rows
        .iter()
        .find(|row| row["provider"].is_null())
        .expect("row for a request that never reached a provider");
    assert_eq!(unknown["requests"], 1);
    assert_eq!(unknown["input_tokens"], 2);
    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn statistics_flag_history_that_covers_fewer_requests_than_the_totals() {
    let (database, path) = test_db().await;
    let telemetry = Telemetry::new(database.clone());
    // The rollup counts three requests while only one request-log row is
    // retained, which is what a bounded request history looks like once the
    // retained rows or retention days cover less traffic than the selected
    // statistics range. The totals stay authoritative; the model breakdown
    // reports that it covers less.
    for _ in 0..3 {
        let analytics = telemetry.start_request("key-1".to_owned());
        analytics.set_requested_model(Some("provider/model"));
        analytics.set_token_usage(Some(10), Some(4));
        analytics.finish(true);
    }
    telemetry.enqueue_request_log(RequestLogRecord {
        id: "log-retained".to_owned(),
        request_id: "request-retained".to_owned(),
        route_alias: "default".to_owned(),
        route_id: None,
        provider_id: Some("provider".to_owned()),
        provider_credential_id: None,
        api_key_id: Some("key-1".to_owned()),
        model: "provider/model".to_owned(),
        client_protocol: "chat_completions".to_owned(),
        upstream_protocol: Some("chat_completions".to_owned()),
        proxy_id: None,
        status: 200,
        duration_ms: 12,
        input_tokens: Some(10),
        output_tokens: Some(4),
        cached_tokens: None,
        cache_input_tokens: None,
        reasoning_effort: None,
        cost_micro_usd: None,
        error: None,
    });
    telemetry.flush().await.expect("flush telemetry");

    let snapshot = statistics_snapshot(&database, "30d", 30 * 24 * 60, &telemetry)
        .await
        .expect("statistics snapshot");
    assert_eq!(snapshot["total_requests"], 3);
    assert_eq!(snapshot["logged_requests"], 1);
    assert_eq!(snapshot["model_breakdown_incomplete"], true);
    assert_eq!(snapshot["route_breakdown_incomplete"], true);
    assert_eq!(snapshot["route_breakdown_truncated"], false);
    assert_eq!(snapshot["model_breakdown_truncated"], false);
    assert_eq!(
        snapshot["model_breakdown"][0]["requests"], 1,
        "the retained history is reported as-is"
    );
    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

/// Builds a retained request-log row from the fields the history views read, so
/// each test only spells out the values it asserts on.
fn history_row(
    id: &str,
    route_alias: &str,
    provider_id: Option<&str>,
    api_key_id: Option<&str>,
    status: i64,
    duration_ms: i64,
    cost_micro_usd: Option<i64>,
) -> RequestLogRecord {
    RequestLogRecord {
        id: id.to_owned(),
        request_id: format!("request-{id}"),
        route_alias: route_alias.to_owned(),
        route_id: None,
        provider_id: provider_id.map(str::to_owned),
        provider_credential_id: None,
        api_key_id: api_key_id.map(str::to_owned),
        model: "shared/model".to_owned(),
        client_protocol: "chat_completions".to_owned(),
        upstream_protocol: Some("chat_completions".to_owned()),
        proxy_id: None,
        status,
        duration_ms,
        input_tokens: Some(10),
        output_tokens: Some(4),
        cached_tokens: None,
        cache_input_tokens: None,
        reasoning_effort: None,
        cost_micro_usd,
        error: None,
    }
}

#[tokio::test]
async fn history_views_group_retained_rows_by_provider_status_cost_and_latency() {
    let (database, path) = test_db().await;
    let telemetry = Telemetry::new(database.clone());
    // Three retained rows: two served by provider-a (one fast, one mid), and one
    // that failed at provider-b after a slow response and reported no cost.
    for (id, route_alias, provider, key, status, duration_ms, cost) in [
        (
            "log-a-fast",
            "shared-combo",
            Some("provider-a"),
            Some("key-1"),
            200,
            80,
            Some(1_000),
        ),
        (
            "log-a-slow",
            "shared-combo",
            Some("provider-a"),
            Some("key-1"),
            200,
            300,
            Some(2_000),
        ),
        (
            "log-b-failed",
            "shared-combo",
            Some("provider-b"),
            Some("key-2"),
            502,
            20_000,
            None,
        ),
    ] {
        telemetry.enqueue_request_log(history_row(
            id,
            route_alias,
            provider,
            key,
            status,
            duration_ms,
            cost,
        ));
    }
    telemetry.flush().await.expect("flush telemetry");

    let snapshot = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("statistics snapshot");
    assert_eq!(snapshot["logged_requests"], 3);
    assert_eq!(snapshot["history_truncated"], false);
    assert_eq!(
        snapshot["model_breakdown_incomplete"], false,
        "the flag only fires when history covers fewer rows than the totals; here no rollup \
         aggregate was seeded, so it is the totals that cover less"
    );
    assert_eq!(snapshot["route_breakdown_incomplete"], false);
    assert_eq!(snapshot["route_breakdown_truncated"], false);
    let routes = snapshot["route_breakdown"]
        .as_array()
        .expect("route breakdown rows");
    assert_eq!(routes.len(), 1);
    assert_eq!(routes[0]["route_alias"], "shared-combo");
    assert_eq!(routes[0]["requests"], 3);
    assert_eq!(routes[0]["successes"], 2);
    assert_eq!(routes[0]["failures"], 1);
    assert!(
        (routes[0]["success_rate"]
            .as_f64()
            .expect("success_rate should be numeric")
            - 200.0 / 3.0)
            .abs()
            < 1e-9
    );

    // Changing the client-visible alias while keeping the serving model fixed
    // must produce separate route groups, never a model-name collision.
    telemetry.enqueue_request_log(history_row(
        "log-other-route",
        "shared/model",
        Some("provider-a"),
        Some("key-1"),
        503,
        50,
        None,
    ));
    telemetry.flush().await.expect("flush second route");
    let route_snapshot = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("statistics with two route aliases");
    let routes = route_snapshot["route_breakdown"]
        .as_array()
        .expect("route breakdown rows");
    assert_eq!(routes.len(), 2);
    assert_eq!(routes[0]["route_alias"], "shared-combo");
    assert_eq!(routes[0]["requests"], 3);
    assert_eq!(routes[1]["route_alias"], "shared/model");
    assert_eq!(routes[1]["requests"], 1);
    assert_eq!(routes[1]["failures"], 1);

    // Providers are ranked by request count; a lower-ranked provider keeps its
    // own row instead of being merged into the leader.
    assert_eq!(snapshot["providers"]["truncated"], false);
    let providers = snapshot["providers"]["rows"]
        .as_array()
        .expect("provider rows");
    assert_eq!(providers.len(), 2);
    let provider_a = &providers[0];
    assert_eq!(provider_a["provider"], "provider-a");
    assert_eq!(provider_a["requests"], 2);
    assert_eq!(provider_a["successes"], 2);
    assert_eq!(provider_a["success_rate"], 100.0);
    assert_eq!(provider_a["average_latency_ms"], 190.0);
    assert_eq!(provider_a["input_tokens"], 20);
    assert_eq!(provider_a["cost_micro_usd"], 3_000);
    assert_eq!(provider_a["cost_reported_micro_usd"], 3_000);
    assert_eq!(provider_a["cost_events"], 2);
    assert_eq!(provider_a["missing_cost_events"], 0);
    let provider_b = &providers[1];
    assert_eq!(provider_b["provider"], "provider-b");
    assert_eq!(provider_b["requests"], 1);
    assert_eq!(provider_b["successes"], 0);
    assert_eq!(provider_b["success_rate"], 0.0);
    assert_eq!(provider_b["average_latency_ms"], 20_000.0);
    // A provider whose requests never reported a cost has no total to show: the
    // exact total stays null while the reported sum records what is known.
    assert!(
        provider_b["cost_micro_usd"].is_null(),
        "a partial spend total must not read as a complete one"
    );
    assert_eq!(provider_b["cost_reported_micro_usd"], 0);
    assert_eq!(provider_b["cost_events"], 0);
    assert_eq!(provider_b["missing_cost_events"], 1);

    assert_eq!(snapshot["statuses"]["truncated"], false);
    let statuses = snapshot["statuses"]["rows"]
        .as_array()
        .expect("status rows");
    assert_eq!(statuses.len(), 2);
    assert_eq!(statuses[0]["status"], 200);
    assert_eq!(statuses[0]["requests"], 2);
    assert_eq!(statuses[0]["successes"], 2);
    assert_eq!(statuses[1]["status"], 502);
    assert_eq!(statuses[1]["requests"], 1);
    assert_eq!(statuses[1]["successes"], 0);

    // The 1d range is one bucket per hour, and rows written by this test land in
    // the newest one.
    assert_eq!(snapshot["series"]["truncated"], false);
    assert_eq!(snapshot["series"]["bucket_seconds"], 3_600);
    let points = snapshot["series"]["points"]
        .as_array()
        .expect("series points");
    assert_eq!(points.len(), 24);
    let bucketed = points
        .iter()
        .map(|point| point["requests"].as_i64().unwrap_or_default())
        .sum::<i64>();
    assert_eq!(
        bucketed, 3,
        "every retained row lands in exactly one bucket"
    );
    let newest = &points[23];
    assert_eq!(newest["requests"], 3);
    assert_eq!(newest["successes"], 2);
    assert_eq!(newest["failures"], 1);
    assert_eq!(newest["input_tokens"], 30);
    assert_eq!(newest["output_tokens"], 12);
    assert!(newest["cost_micro_usd"].is_null());
    assert_eq!(newest["cost_reported_micro_usd"], 3_000);
    assert_eq!(newest["missing_cost_events"], 1);

    // Latency is estimated from a fixed histogram, so the reported percentiles
    // are bucket tops and the slowest bucket makes them a floor.
    let latency = &snapshot["latency"];
    assert_eq!(latency["samples"], 3);
    assert_eq!(latency["open_ended"], true);
    let average = latency["average_ms"].as_f64().expect("average latency");
    assert!(
        (average - 6_793.333).abs() < 0.01,
        "average latency was {average}"
    );
    let buckets = latency["buckets"]
        .as_array()
        .expect("latency buckets")
        .iter()
        .map(|bucket| bucket.as_i64().expect("bucket count"))
        .collect::<Vec<_>>();
    assert_eq!(buckets, vec![1, 0, 1, 0, 0, 0, 0, 1]);
    assert_eq!(latency["p50_ms"], 500.0);
    // One slow request exists, but it decides only the percentiles whose own
    // sample lands in the open bucket, not the median.
    assert_eq!(latency["p50_is_floor"], false);
    assert_eq!(latency["p95_ms"], 15_000.0);
    assert_eq!(latency["p95_is_floor"], true);
    assert_eq!(latency["p99_ms"], 15_000.0);
    assert_eq!(latency["p99_is_floor"], true);

    let cost = &snapshot["cost"];
    assert_eq!(cost["requests"], 3);
    assert!(cost["cost_micro_usd"].is_null());
    assert_eq!(cost["cost_reported_micro_usd"], 3_000);
    assert_eq!(cost["cost_events"], 2);
    assert_eq!(cost["missing_cost_events"], 1);
    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn time_to_first_token_average_covers_only_streamed_requests() {
    let (database, path) = test_db().await;
    let current = unix_minute();
    let recent = current.saturating_sub(5);
    let base = StatisticsEvent {
        api_key_id: "key".to_owned(),
        requested_model: "model".to_owned(),
        minute: recent,
        succeeded: true,
        duration_ms: 8,
        input_tokens: 3,
        output_tokens: 2,
        cached_tokens: 0,
        cache_input_tokens: 3,
        first_output_ms: Some(120),
    };
    let events = [
        StatisticsEvent {
            first_output_ms: Some(120),
            ..base.clone()
        },
        StatisticsEvent {
            first_output_ms: Some(180),
            ..base.clone()
        },
        // A request that never produced output contributes no sample, or the
        // average would describe every request instead of the streamed ones.
        StatisticsEvent {
            first_output_ms: None,
            ..base.clone()
        },
    ];
    let mut aggregates = HashMap::new();
    for event in &events {
        add_aggregate(&mut aggregates, event.minute, 0, "", event);
    }
    database
        .write(move |transaction| {
            for (key, counts) in &aggregates {
                let minute = minute_key(key.minute, key.dimension_kind, &key.dimension_id)?;
                transaction.put(Table::UsageMinutes, &minute, &counts_record(*counts))?;
                for (window, _) in STATISTICS_RANGES {
                    let aggregate = window_key(window, key.dimension_kind, &key.dimension_id)?;
                    update_window_counts(
                        transaction,
                        &aggregate,
                        window,
                        key.dimension_kind,
                        &key.dimension_id,
                        *counts,
                    )?;
                }
            }
            Ok(())
        })
        .await
        .expect("seed statistic buckets");

    let telemetry = Telemetry::new(database.clone());
    let snapshot = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("statistics snapshot");
    assert_eq!(snapshot["total_requests"], 3);
    assert_eq!(snapshot["time_to_first_token_samples"], 2);
    assert_eq!(snapshot["average_time_to_first_token_ms"], 150.0);

    // Dropping the counters behind the average clears both the value and its
    // sample count, so a period without streamed responses reports no estimate
    // instead of a stale one.
    telemetry
        .clear_request_history()
        .await
        .expect("clear request history");
    let cleared = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("cleared statistics snapshot");
    assert_eq!(cleared["total_requests"], 0);
    assert_eq!(cleared["time_to_first_token_samples"], 0);
    assert!(cleared["average_time_to_first_token_ms"].is_null());
    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn traffic_time_series_reflects_usage_minutes_when_request_logs_are_pruned() {
    let (database, path) = test_db().await;
    let telemetry = Telemetry::new(database.clone());
    let current_minute = unix_minute();

    let base = Counts {
        requests: 5,
        succeeded: 4,
        failed: 1,
        duration_ms: 1_000,
        input_tokens: 50_000,
        output_tokens: 2_500,
        cached_tokens: 10_000,
        cache_input_tokens: 50_000,
        first_output_ms: 0,
        first_output_events: 0,
        cost_micro_usd: 0,
        cost_events: 0,
    };
    let minutes_and_counts = [
        (current_minute, base),
        (current_minute - 120, base),
        (current_minute - 300, base),
    ];

    database
        .write(move |transaction| {
            for (minute, counts) in minutes_and_counts {
                seed_global_minute(transaction, minute, counts, current_minute)?;
            }
            Ok(())
        })
        .await
        .expect("seed usage minutes");

    telemetry.flush().await.expect("flush telemetry");

    let snapshot = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("statistics snapshot");

    assert_eq!(snapshot["total_requests"], 15);
    assert_eq!(snapshot["input_tokens"], 150_000);
    assert_eq!(snapshot["output_tokens"], 7_500);
    assert_eq!(snapshot["logged_requests"], 15);

    let points = snapshot["series"]["points"]
        .as_array()
        .expect("series points");
    assert_eq!(points.len(), 24);

    let total_series_requests: i64 = points
        .iter()
        .map(|p| p["requests"].as_i64().unwrap_or(0))
        .sum();
    let total_series_input_tokens: i64 = points
        .iter()
        .map(|p| p["input_tokens"].as_i64().unwrap_or(0))
        .sum();
    let total_series_output_tokens: i64 = points
        .iter()
        .map(|p| p["output_tokens"].as_i64().unwrap_or(0))
        .sum();

    assert_eq!(
        total_series_requests, 15,
        "all requests across all hours are represented in series"
    );
    assert_eq!(
        total_series_input_tokens, 150_000,
        "all input tokens are represented in series"
    );
    assert_eq!(
        total_series_output_tokens, 7_500,
        "all output tokens are represented in series"
    );

    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn request_logs_survive_telemetry_and_database_restart() {
    let (database, path) = test_db().await;
    let telemetry = Telemetry::new(database.clone());
    telemetry.enqueue_request_log(RequestLogRecord {
        id: "log-restart".to_owned(),
        request_id: "request-restart".to_owned(),
        route_alias: "default".to_owned(),
        route_id: None,
        provider_id: Some("provider".to_owned()),
        provider_credential_id: None,
        api_key_id: None,
        model: "provider/model".to_owned(),
        client_protocol: "chat_completions".to_owned(),
        upstream_protocol: Some("chat_completions".to_owned()),
        proxy_id: None,
        status: 200,
        duration_ms: 12,
        input_tokens: None,
        output_tokens: None,
        cached_tokens: None,
        cache_input_tokens: None,
        reasoning_effort: None,
        cost_micro_usd: None,
        error: None,
    });
    telemetry
        .shutdown(Duration::from_secs(2))
        .await
        .expect("shutdown flushes request log");
    drop(telemetry);
    drop(database);

    // The writer task releases its Database clone only after it observes the
    // closed channel, which can lag under parallel test load; retry briefly
    // instead of racing the writer's exit.
    let mut reopened = None;
    for _ in 0..40 {
        match db::connect(&path).await {
            Ok(database) => {
                reopened = Some(database);
                break;
            }
            Err(_) => tokio::time::sleep(Duration::from_millis(25)).await,
        }
    }
    let reopened = reopened.expect("reopen database");
    let log = reopened
        .read(|transaction| {
            let record = transaction.get::<Record>(Table::RequestLogs, "log-restart")?;
            let indexes = transaction.scan_prefix::<String>(
                Table::RequestLogIndex,
                db::REQUEST_LOG_INDEX_PREFIX,
                10,
            )?;
            Ok((record, indexes))
        })
        .await
        .expect("read request log after restart");
    assert_eq!(
        log.0.as_ref().and_then(|record| record.field("id")),
        Some(&Field::Text("log-restart".to_owned()))
    );
    assert!(log.1.iter().any(|(_, id)| id == "log-restart"));

    drop(reopened);
    remove_test_database(&path);
}

#[tokio::test]
async fn provider_usage_meter_persists_cost_and_marks_missing_cost_as_partial() {
    let (database, path) = test_db().await;
    database
        .write(|transaction| {
            transaction.put(Table::ProviderApiKeys, "credential-cost", &Record::new())?;
            transaction.put(Table::ProviderApiKeys, "credential-partial", &Record::new())
        })
        .await
        .expect("seed provider credentials");
    let telemetry = Telemetry::new(database.clone());
    telemetry.record_provider_usage(
        "credential-cost".to_owned(),
        Some(125_000),
        Some(10),
        Some(4),
    );
    telemetry.record_provider_usage("credential-partial".to_owned(), None, Some(7), Some(3));
    telemetry.flush().await.expect("flush provider usage");

    let cost_snapshot = provider_usage_meter_snapshot(&database, "credential-cost")
        .await
        .expect("cost meter snapshot");
    assert_eq!(cost_snapshot["status"], "fresh");
    assert_eq!(cost_snapshot["windows"]["5h"]["cost_micro_usd"], 125_000);
    assert_eq!(cost_snapshot["windows"]["5h"]["input_tokens"], 10);
    assert_eq!(cost_snapshot["windows"]["5h"]["output_tokens"], 4);

    let partial_snapshot = provider_usage_meter_snapshot(&database, "credential-partial")
        .await
        .expect("partial meter snapshot");
    assert_eq!(partial_snapshot["status"], "partial");
    assert!(partial_snapshot["windows"]["5h"]["cost_micro_usd"].is_null());
    assert_eq!(partial_snapshot["windows"]["5h"]["missing_cost_events"], 1);

    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn provider_usage_meter_excludes_rows_outside_the_rolling_window() {
    let (database, path) = test_db().await;
    let current = unix_minute();
    persist_batch(
        &database,
        &[TelemetryMessage::ProviderUsage(ProviderUsageEvent {
            credential_id: "credential-old".to_owned(),
            minute: current.saturating_sub(5 * 60),
            cost_micro_usd: Some(90_000),
            input_tokens: Some(1),
            output_tokens: Some(1),
        })],
    )
    .await
    .expect("persist old provider usage row");
    let snapshot = provider_usage_meter_snapshot(&database, "credential-old")
        .await
        .expect("old meter snapshot");
    assert_eq!(snapshot["windows"]["5h"]["requests"], 0);
    assert!(snapshot["windows"]["5h"]["cost_micro_usd"].is_null());

    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn provider_usage_meter_does_not_reappear_after_credential_deletion() {
    let (database, path) = test_db().await;
    let credential_id = "credential-deleted".to_owned();
    database
        .write({
            let credential_id = credential_id.clone();
            move |transaction| {
                transaction.put(
                    Table::ProviderApiKeys,
                    &credential_id,
                    &Record::new().with("id", Field::Text(credential_id.clone())),
                )
            }
        })
        .await
        .expect("seed provider credential");

    let minute = unix_minute();
    let event = TelemetryMessage::ProviderUsage(ProviderUsageEvent {
        credential_id: credential_id.clone(),
        minute,
        cost_micro_usd: Some(10_000),
        input_tokens: Some(1),
        output_tokens: Some(1),
    });
    persist_batch(&database, &[event])
        .await
        .expect("persist live credential meter");
    let meter_key = provider_usage_key(&credential_id, minute).expect("meter key");
    assert!(
        database
            .read({
                let meter_key = meter_key.clone();
                move |transaction| transaction.get::<Record>(Table::ProviderUsageMeters, &meter_key)
            })
            .await
            .expect("read live meter")
            .is_some()
    );

    database
        .write({
            let credential_id = credential_id.clone();
            let meter_key = meter_key.clone();
            move |transaction| {
                transaction.delete(Table::ProviderUsageMeters, &meter_key)?;
                transaction.delete(Table::ProviderApiKeys, &credential_id)
            }
        })
        .await
        .expect("delete provider credential and meter");

    persist_batch(
        &database,
        &[TelemetryMessage::ProviderUsage(ProviderUsageEvent {
            credential_id: credential_id.clone(),
            minute,
            cost_micro_usd: Some(20_000),
            input_tokens: Some(2),
            output_tokens: Some(2),
        })],
    )
    .await
    .expect("persist late meter event");
    assert!(
        database
            .read(move |transaction| {
                transaction.get::<Record>(Table::ProviderUsageMeters, &meter_key)
            })
            .await
            .expect("read deleted meter")
            .is_none()
    );

    drop(database);
    remove_test_database(&path);
}

#[test]
fn provider_meter_credential_ids_cannot_escape_the_bounded_key_namespace() {
    assert!(valid_provider_credential_id("credential-123"));
    assert!(!valid_provider_credential_id(""));
    assert!(!valid_provider_credential_id("credential/other"));
    assert!(!valid_provider_credential_id("credential\nother"));
    assert!(!valid_provider_credential_id(&"x".repeat(257)));
}

#[test]
fn legacy_statistics_records_default_cache_metrics_without_changing_input_totals() {
    let record = Record::new()
        .with("request_count", Field::I64(1))
        .with("success_count", Field::I64(1))
        .with("failure_count", Field::I64(0))
        .with("duration_ms_total", Field::I64(12))
        .with("input_tokens_total", Field::I64(10))
        .with("output_tokens_total", Field::I64(4));
    let counts = record_counts(&record).expect("legacy statistics record");
    assert_eq!(counts.input_tokens, 10);
    assert_eq!(counts.cached_tokens, 0);
    assert_eq!(counts.cache_input_tokens, 10);
}

#[tokio::test]
async fn clearing_history_uses_generation_to_reset_unbounded_api_key_population() {
    let (database, path) = test_db().await;
    database
        .write(|transaction| transaction.put(Table::ApiKeys, "key-1", &api_key_record("key-1")))
        .await
        .expect("seed API key");
    let telemetry = Telemetry::new(database.clone());
    let analytics = telemetry.start_request("key-1".to_owned());
    analytics.set_requested_model(Some("model"));
    analytics.finish(true);
    telemetry.flush().await.expect("save event");
    telemetry
        .clear_request_history()
        .await
        .expect("clear history");
    let snapshot = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("empty snapshot");
    assert_eq!(snapshot["total_requests"], 0);
    let generation = database
        .read(|transaction| transaction.get::<i64>(Table::Meta, "statistics_generation"))
        .await
        .expect("read generation");
    assert_eq!(generation, Some(1));
    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn statistics_expiry_subtracts_only_the_expired_bucket() {
    let (database, path) = test_db().await;
    let current = unix_minute();
    let old = current.saturating_sub(30 * 24 * 60 + 2_000);
    let recent = current.saturating_sub(10);
    let old_event = StatisticsEvent {
        api_key_id: "key".to_owned(),
        requested_model: "model".to_owned(),
        minute: old,
        succeeded: true,
        duration_ms: 8,
        input_tokens: 3,
        output_tokens: 2,
        cached_tokens: 0,
        cache_input_tokens: 3,
        first_output_ms: Some(40),
    };
    let recent_event = StatisticsEvent {
        minute: recent,
        ..old_event.clone()
    };
    let mut aggregates = HashMap::new();
    for event in [&old_event, &recent_event] {
        add_aggregate(&mut aggregates, event.minute, 0, "", event);
        add_aggregate(&mut aggregates, event.minute, 1, &event.api_key_id, event);
        if let Some(model_dimension) =
            api_key_model_dimension_id(&event.api_key_id, &event.requested_model)
        {
            add_aggregate(&mut aggregates, event.minute, 3, &model_dimension, event);
        }
        add_aggregate(
            &mut aggregates,
            event.minute,
            2,
            &event.requested_model,
            event,
        );
    }
    database
        .write(move |transaction| {
            for (window, _) in STATISTICS_RANGES {
                transaction.put(
                    Table::UsageExpiryCursor,
                    &window.to_string(),
                    &cursor_record(old.saturating_sub(1), 0, ""),
                )?;
            }
            for (key, counts) in &aggregates {
                let minute = minute_key(key.minute, key.dimension_kind, &key.dimension_id)?;
                transaction.put(Table::UsageMinutes, &minute, &counts_record(*counts))?;
                for (window, _) in STATISTICS_RANGES {
                    let aggregate = window_key(window, key.dimension_kind, &key.dimension_id)?;
                    update_window_counts(
                        transaction,
                        &aggregate,
                        window,
                        key.dimension_kind,
                        &key.dimension_id,
                        *counts,
                    )?;
                }
            }
            Ok(())
        })
        .await
        .expect("seed statistic buckets");
    expire_statistics(&database, current)
        .await
        .expect("expire old buckets");
    let month_summary = window_key(30 * 24 * 60, 0, "").expect("month summary key");
    let counts = database
        .read(move |transaction| {
            transaction
                .get::<Record>(Table::UsageWindows, &month_summary)
                .map(|record| record.map(|record| record_counts(&record)).transpose())
        })
        .await
        .expect("read month summary")
        .expect("summary exists")
        .expect("valid counts");
    assert_eq!(counts.requests, 1);
    // Expiring the old bucket has to remove its time-to-first-output sample
    // too, or the rolling average would keep weighing a request that is no
    // longer in the window.
    assert_eq!(counts.first_output_ms, 40);
    assert_eq!(counts.first_output_events, 1);
    let month_key_model =
        window_key(30 * 24 * 60, 3, "key/model").expect("month API key model key");
    let model_counts = database
        .read(move |transaction| {
            transaction
                .get::<Record>(Table::UsageWindows, &month_key_model)
                .map(|record| record.map(|record| record_counts(&record)).transpose())
        })
        .await
        .expect("read month API key model")
        .expect("API key model exists")
        .expect("valid API key model counts");
    assert_eq!(model_counts.requests, 1);
    drop(database);
    remove_test_database(&path);
}

/// Enqueues one request worth of telemetry the way the gateway's request path
/// does: an API key usage event, a statistics event, a request log, and a
/// provider cost event.
fn enqueue_request(telemetry: &Telemetry, index: usize) {
    let api_key_id = if index.is_multiple_of(2) {
        "key-1"
    } else {
        "key-2"
    };
    telemetry.record_api_key_usage(api_key_id.to_owned());
    let analytics = telemetry.start_request(api_key_id.to_owned());
    analytics.set_requested_model(Some("provider/model"));
    analytics.set_token_usage(Some(10), Some(4));
    analytics.finish(true);
    telemetry.enqueue_request_log(RequestLogRecord {
        id: format!("log-{index}"),
        request_id: format!("request-{index}"),
        route_alias: "default".to_owned(),
        route_id: None,
        provider_id: Some("provider".to_owned()),
        provider_credential_id: Some("cred-1".to_owned()),
        api_key_id: Some(api_key_id.to_owned()),
        model: "provider/model".to_owned(),
        client_protocol: "chat_completions".to_owned(),
        upstream_protocol: Some("chat_completions".to_owned()),
        proxy_id: None,
        status: 200,
        duration_ms: 12,
        input_tokens: Some(10),
        output_tokens: Some(4),
        cached_tokens: Some(6),
        cache_input_tokens: Some(10),
        reasoning_effort: Some("high".to_owned()),
        cost_micro_usd: Some(125_000),
        error: None,
    });
    telemetry.record_provider_usage("cred-1".to_owned(), Some(125_000), Some(10), Some(4));
}

/// Request rates this harness paces through the telemetry writer.
///
/// The 10 ms pacing step caps the delivered rate at roughly 1.2k requests per
/// second on Windows, so a higher target would only repeat the same load.
#[cfg(not(windows))]
const SWEEP_RATES: [usize; 5] = [125, 250, 500, 1_000, 2_000];
#[cfg(windows)]
const SWEEP_RATES: [usize; 4] = [125, 250, 500, 1_000];
const SWEEP_SECONDS: usize = 3;

/// Sustained request traffic must reach the writer without the bounded queue
/// overflowing.
///
/// This sweeps the rates a single process is expected to serve and prints what
/// each one measured. The loss budget stays loose so a slower machine does not
/// turn a timing measurement into a flake, while still catching the regression
/// this replaced: when every dropped event woke the writer for a counters
/// transaction, the same sweep lost 13% of its events at the top rates.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn paced_request_traffic_does_not_overflow_the_telemetry_queue() {
    let (database, path) = test_db().await;
    database
        .write(|transaction| {
            transaction.put(Table::ApiKeys, "key-1", &api_key_record("Key One"))?;
            transaction.put(Table::ApiKeys, "key-2", &api_key_record("Key Two"))?;
            transaction.put(
                Table::ProviderApiKeys,
                "cred-1",
                &Record::new().with("id", Field::Text("cred-1".to_owned())),
            )
        })
        .await
        .expect("seed records");
    let telemetry = Telemetry::new(database.clone());
    let mut index = 0;
    for rate in SWEEP_RATES {
        let before = telemetry.drop_counters().total();
        let requests = rate * SWEEP_SECONDS;
        let chunk = (rate / 100).max(1);
        let started = std::time::Instant::now();
        let mut sent = 0;
        while sent < requests {
            let this_chunk = chunk.min(requests - sent);
            for _ in 0..this_chunk {
                enqueue_request(&telemetry, index);
                index += 1;
            }
            sent += this_chunk;
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            // The writer shares the process CPU with every other test in the
            // full suite. Yielding the OS thread here keeps the paced producer
            // from starving it under parallel load; the drop assertion below
            // still measures real queue overflow.
            std::thread::yield_now();
            tokio::task::yield_now().await;
        }
        telemetry.flush().await.expect("flush telemetry");
        let dropped = telemetry.drop_counters().total() - before;
        let events = requests * 4;
        let drop_pct = dropped as f64 * 100.0 / events as f64;
        println!(
            "SWEEP rate={rate}/s events={events} dropped={dropped} drop_pct={drop_pct:.2} paced_ms={}",
            started.elapsed().as_millis(),
        );
        if rate <= 500 {
            assert_eq!(
                dropped, 0,
                "request logging at {rate}/s lost {dropped} of {events} events"
            );
        }
        assert!(
            drop_pct <= 1.0,
            "request logging at {rate}/s lost {drop_pct:.2}% of its events"
        );
    }
    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn time_series_matches_usage_minutes_even_when_request_logs_are_pruned() {
    let (database, path) = test_db().await;
    let now_minute = unix_minute();
    let minute_5h_ago = now_minute - 300;
    let minute_2h_ago = now_minute - 120;
    let minute_now = now_minute;

    let counts_5h = Counts {
        requests: 50,
        succeeded: 48,
        failed: 2,
        duration_ms: 100_000,
        input_tokens: 1_000_000,
        output_tokens: 20_000,
        cached_tokens: 500_000,
        cache_input_tokens: 1_000_000,
        first_output_ms: 5_000,
        first_output_events: 48,
        cost_micro_usd: 0,
        cost_events: 0,
    };
    let counts_2h = Counts {
        requests: 100,
        succeeded: 99,
        failed: 1,
        duration_ms: 250_000,
        input_tokens: 2_500_000,
        output_tokens: 50_000,
        cached_tokens: 1_200_000,
        cache_input_tokens: 2_500_000,
        first_output_ms: 10_000,
        first_output_events: 99,
        cost_micro_usd: 0,
        cost_events: 0,
    };
    let counts_now = Counts {
        requests: 1,
        succeeded: 1,
        failed: 0,
        duration_ms: 4_683,
        input_tokens: 91_884,
        output_tokens: 54,
        cached_tokens: 0,
        cache_input_tokens: 91_884,
        first_output_ms: 500,
        first_output_events: 1,
        cost_micro_usd: 0,
        cost_events: 0,
    };

    database
        .write(move |transaction| {
            seed_global_minute(transaction, minute_5h_ago, counts_5h, now_minute)?;
            seed_global_minute(transaction, minute_2h_ago, counts_2h, now_minute)?;
            seed_global_minute(transaction, minute_now, counts_now, now_minute)
        })
        .await
        .expect("seed usage minutes");

    let telemetry = Telemetry::new(database.clone());

    let snapshot = statistics_snapshot(&database, "1d", 1440, &telemetry)
        .await
        .expect("statistics snapshot");

    assert_eq!(snapshot["total_requests"], 151);
    assert_eq!(snapshot["input_tokens"], 3_591_884);
    assert_eq!(snapshot["output_tokens"], 70_054);
    assert_eq!(snapshot["logged_requests"], 151);
    assert_eq!(snapshot["model_breakdown_incomplete"], false);

    let points = snapshot["series"]["points"]
        .as_array()
        .expect("points array");
    assert_eq!(points.len(), 24);

    let sum_requests: i64 = points
        .iter()
        .map(|p| p["requests"].as_i64().unwrap_or(0))
        .sum();
    let sum_input_tokens: i64 = points
        .iter()
        .map(|p| p["input_tokens"].as_i64().unwrap_or(0))
        .sum();
    let sum_output_tokens: i64 = points
        .iter()
        .map(|p| p["output_tokens"].as_i64().unwrap_or(0))
        .sum();
    let sum_successes: i64 = points
        .iter()
        .map(|p| p["successes"].as_i64().unwrap_or(0))
        .sum();
    let sum_failures: i64 = points
        .iter()
        .map(|p| p["failures"].as_i64().unwrap_or(0))
        .sum();

    assert_eq!(sum_requests, snapshot["total_requests"].as_i64().unwrap());
    assert_eq!(sum_input_tokens, snapshot["input_tokens"].as_i64().unwrap());
    assert_eq!(
        sum_output_tokens,
        snapshot["output_tokens"].as_i64().unwrap()
    );
    assert_eq!(sum_successes, snapshot["successes"].as_i64().unwrap());
    assert_eq!(sum_failures, snapshot["failures"].as_i64().unwrap());

    let non_zero_buckets = points
        .iter()
        .filter(|p| p["requests"].as_i64().unwrap_or(0) > 0)
        .count();
    assert_eq!(
        non_zero_buckets, 3,
        "all 3 distinct hourly buckets must have data"
    );

    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn api_key_time_series_matches_usage_minutes_for_api_key() {
    let (database, path) = test_db().await;
    let now_minute = unix_minute();
    let minute_3h_ago = now_minute - 180;

    let counts = Counts {
        requests: 25,
        succeeded: 25,
        failed: 0,
        duration_ms: 50_000,
        input_tokens: 500_000,
        output_tokens: 10_000,
        cached_tokens: 200_000,
        cache_input_tokens: 500_000,
        first_output_ms: 2_000,
        first_output_events: 25,
        cost_micro_usd: 0,
        cost_events: 0,
    };

    database
        .write(move |transaction| {
            transaction.put(Table::ApiKeys, "key-ts", &api_key_record("Key TimeSeries"))?;
            seed_api_key_minute(transaction, minute_3h_ago, "key-ts", counts, now_minute)?;
            Ok(())
        })
        .await
        .expect("seed API key usage minutes");

    let telemetry = Telemetry::new(database.clone());
    let snapshot = api_key_statistics_snapshot(&database, "key-ts", "1d", 1440, &telemetry)
        .await
        .expect("API key statistics snapshot");

    assert_eq!(snapshot["total_requests"], 25);
    assert_eq!(snapshot["input_tokens"], 500_000);
    assert_eq!(snapshot["output_tokens"], 10_000);

    let points = snapshot["series"]["points"]
        .as_array()
        .expect("series points");
    assert_eq!(points.len(), 24);
    let sum_tokens: i64 = points
        .iter()
        .map(|p| p["input_tokens"].as_i64().unwrap_or(0))
        .sum();
    assert_eq!(sum_tokens, 500_000);

    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn api_key_summaries_cover_used_and_unused_keys_in_one_read() {
    let (database, path) = test_db().await;
    database
        .write(|transaction| {
            transaction.put(Table::ApiKeys, "key-1", &api_key_record("Key One"))?;
            transaction.put(Table::ApiKeys, "key-2", &api_key_record("Key Two"))
        })
        .await
        .expect("seed API keys");
    let telemetry = Telemetry::new(database.clone());
    let analytics = telemetry.start_request("key-1".to_owned());
    analytics.set_requested_model(Some("provider/model"));
    analytics.set_token_usage(Some(10), Some(4));
    analytics.set_cached_token_usage(Some(6), Some(10));
    analytics.finish(true);
    telemetry.record_api_key_usage("key-1".to_owned());
    telemetry.flush().await.expect("flush telemetry");

    let ids = vec!["key-1".to_owned(), "key-2".to_owned()];
    let payload = api_key_summaries_snapshot(&database, &ids, "1d", 1440)
        .await
        .expect("bulk summaries snapshot");
    assert_eq!(payload["range"], "1d");
    let keys = payload["keys"].as_array().expect("keys array");
    assert_eq!(keys.len(), 2);
    assert_eq!(keys[0]["api_key_id"], "key-1");
    assert_eq!(keys[0]["total_requests"], 1);
    assert_eq!(keys[0]["failures"], 0);
    assert_eq!(keys[0]["input_tokens"], 10);
    assert_eq!(keys[0]["output_tokens"], 4);
    assert_eq!(keys[0]["cached_tokens"], 6);
    assert_eq!(keys[1]["api_key_id"], "key-2");
    assert_eq!(keys[1]["total_requests"], 0);
    assert_eq!(keys[1]["success_rate"], 0.0);

    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn traffic_series_groups_same_model_by_provider_and_bounds_the_window() {
    use super::traffic::{TrafficWindow, traffic_series_from_request_logs};

    let (database, path) = test_db().await;
    let start = 1_800_000_000;
    let end = start + 3600;
    database
        .write(move |transaction| {
            for (id, offset, provider, input) in [
                ("before", -1, "provider-a", 50),
                ("first", 0, "provider-a", 2),
                ("second", 10, "provider-b", 20),
                ("later", 300, "provider-a", 3),
                ("after", 3600, "provider-b", 100),
            ] {
                let time = crate::support::calendar::format_utc_timestamp((start + offset) as u64);
                let row = Record::new()
                    .with("model", Field::Text("same-model".to_owned()))
                    .with("provider_id", Field::Text(provider.to_owned()))
                    .with("input_tokens", Field::I64(input))
                    .with("output_tokens", Field::I64(4))
                    .with("cached_tokens", Field::I64(1));
                transaction.put(Table::RequestLogs, id, &row)?;
                transaction.put(
                    Table::RequestLogIndex,
                    &db::request_log_index_key(&time, id)?,
                    &id,
                )?;
            }
            Ok(())
        })
        .await
        .expect("seed time-indexed requests");
    let window = TrafficWindow::new(start, end, end).expect("valid hour");
    let series = database
        .read(move |txn| traffic_series_from_request_logs(txn, window))
        .await
        .expect("traffic buckets");
    let value = serde_json::to_value(series).expect("serialize traffic");
    assert_eq!(value["starts"].as_array().expect("starts").len(), 12);
    assert_eq!(value["requests"][0]["provider"], "provider-a");
    assert_eq!(value["requests"][0]["points"][0]["requests"], 1);
    assert_eq!(value["requests"][0]["points"][1]["requests"], 1);
    assert_eq!(value["tokens"][0]["provider"], "provider-b");
    assert_eq!(value["tokens"][0]["points"][0]["tokens"], 25);
    assert_eq!(value["tokens"][0]["points"][11]["tokens"], 0);
    assert!(TrafficWindow::new(start, end + 1, end).is_none());
    assert!(TrafficWindow::new(start, start + 91 * 86_400, start + 91 * 86_400).is_none());
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn traffic_series_survives_reopen_and_startup_retention() {
    use super::traffic::{TrafficWindow, traffic_series_from_request_logs};

    let (database, path) = test_db().await;
    let now = unix_seconds();
    let window = TrafficWindow::new(now - 3600, now, now).expect("valid hour");
    database
        .write(move |transaction| {
            for (id, age, tokens) in [
                ("expired", 2 * 86_400, 50),
                ("recent-first", 600, 7),
                ("recent-last", 60, 11),
            ] {
                let timestamp = crate::support::calendar::format_utc_timestamp((now - age) as u64);
                let record = Record::new()
                    .with("created_at", Field::Text(timestamp.clone()))
                    .with("model", Field::Text("test-model".to_owned()))
                    .with("provider_id", Field::Text("test-provider".to_owned()))
                    .with("input_tokens", Field::I64(tokens));
                transaction.put(Table::RequestLogs, id, &record)?;
                transaction.put(
                    Table::RequestLogIndex,
                    &db::request_log_index_key(&timestamp, id)?,
                    &id,
                )?;
                transaction.put(
                    Table::RequestLogIndex,
                    &db::request_log_desc_index_key(&timestamp, id)?,
                    &id,
                )?;
            }
            transaction.put(Table::Meta, "request_log_count", &3_i64)
        })
        .await
        .expect("seed retained and expired request logs");
    let before = database
        .read(move |txn| traffic_series_from_request_logs(txn, window))
        .await
        .expect("read traffic before restart");
    let before = serde_json::to_value(before).expect("serialize traffic");
    assert_eq!(before["requests"][0]["points"][10]["requests"], 1);
    assert_eq!(before["tokens"][0]["points"][11]["tokens"], 11);
    drop(database);

    let database = db::connect(&path).await.expect("reopen test database");
    assert!(
        db::prune_request_logs_batch(&database, 1, 100_000)
            .await
            .expect("run startup retention")
    );
    assert!(
        !db::prune_request_logs_batch(&database, 1, 100_000)
            .await
            .expect("finish startup retention")
    );
    let after = database
        .read(move |txn| {
            assert!(txn.get::<Record>(Table::RequestLogs, "expired")?.is_none());
            assert_eq!(txn.get::<i64>(Table::Meta, "request_log_count")?, Some(2));
            traffic_series_from_request_logs(txn, window)
        })
        .await
        .expect("read traffic after restart");
    let after = serde_json::to_value(after).expect("serialize traffic");
    assert_eq!(
        without_coverage(after.clone()),
        without_coverage(before.clone())
    );
    assert_eq!(before["coverage"]["complete"], true);
    // The expired entry is gone, so the oldest kept entry, ten minutes old, starts
    // after the hour-long window, which can no longer be shown complete.
    assert_eq!(after["coverage"]["covered_from"], now - 600 + 1);
    assert_eq!(after["coverage"]["complete"], false);

    assert!(
        db::prune_request_logs_batch(&database, 1, 1)
            .await
            .expect("enforce a lower row cap")
    );
    assert!(
        !db::prune_request_logs_batch(&database, 1, 1)
            .await
            .expect("finish row cap pruning")
    );
    database
        .read(|txn| {
            assert!(
                txn.get::<Record>(Table::RequestLogs, "recent-first")?
                    .is_none()
            );
            assert!(
                txn.get::<Record>(Table::RequestLogs, "recent-last")?
                    .is_some()
            );
            assert_eq!(txn.get::<i64>(Table::Meta, "request_log_count")?, Some(1));
            Ok(())
        })
        .await
        .expect("only the oldest excess row is pruned");
    drop(database);
    remove_test_database(&path);
}

/// One request-log row with an explicit timestamp, for traffic tests.
struct TimedRow {
    id: String,
    at: i64,
    model: String,
    provider: String,
    input: i64,
    output: i64,
    cached: i64,
    cache_input: i64,
}

fn timed_row(index: usize, at: i64, model: &str, provider: &str) -> TimedRow {
    TimedRow {
        id: format!("traffic-{index}"),
        at,
        model: model.to_owned(),
        provider: provider.to_owned(),
        input: 100,
        output: 20,
        cached: 30,
        cache_input: 100,
    }
}

/// Writes request-log rows with their timestamps, as rows stood before rollups
/// existed, then attributes them through the rebuild that fills the minute rollups.
async fn backfill_request_logs(database: &Database, rows: Vec<TimedRow>) {
    database
        .write(move |transaction| {
            let mut state = transaction
                .get::<Record>(Table::StatisticsState, "singleton")?
                .ok_or_else(|| StorageError::Invalid("statistics state missing".to_owned()))?;
            state.insert("rollup_ready", Field::Bool(false));
            transaction.put(Table::StatisticsState, "singleton", &state)?;
            for row in &rows {
                let timestamp = crate::support::calendar::format_utc_timestamp(row.at as u64);
                let record = Record::new()
                    .with("created_at", Field::Text(timestamp.clone()))
                    .with("model", Field::Text(row.model.clone()))
                    .with("provider_id", Field::Text(row.provider.clone()))
                    .with("status", Field::I64(200))
                    .with("duration_ms", Field::I64(10))
                    .with("input_tokens", Field::I64(row.input))
                    .with("output_tokens", Field::I64(row.output))
                    .with("cached_tokens", Field::I64(row.cached))
                    .with("cache_input_tokens", Field::I64(row.cache_input));
                transaction.put(Table::RequestLogs, &row.id, &record)?;
                transaction.put(
                    Table::RequestLogIndex,
                    &db::request_log_index_key(&timestamp, &row.id)?,
                    &row.id,
                )?;
                transaction.put(
                    Table::RequestLogIndex,
                    &db::request_log_desc_index_key(&timestamp, &row.id)?,
                    &row.id,
                )?;
            }
            Ok(())
        })
        .await
        .expect("seed timed request logs");
    for _ in 0..64 {
        rollup::rebuild_rollups(database, unix_minute())
            .await
            .expect("rebuild rollups");
        let ready = database
            .read(super::rollup::rollups_ready)
            .await
            .expect("read rollup readiness");
        if ready {
            return;
        }
    }
    panic!("rollups did not become ready");
}

/// A traffic series without its coverage, which depends on the path that counted it.
fn without_coverage(mut series: serde_json::Value) -> serde_json::Value {
    if let Some(object) = series.as_object_mut() {
        object.remove("coverage");
    }
    series
}

/// Sum of the request counts across every segment of one traffic array.
fn traffic_request_total(series: &serde_json::Value) -> i64 {
    series["requests"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|segment| segment["points"].as_array().into_iter().flatten())
        .filter_map(|point| point["requests"].as_i64())
        .sum()
}

#[tokio::test]
async fn traffic_rollups_match_the_request_log_scan_for_aligned_windows() {
    use super::traffic::{
        TrafficWindow, traffic_series_from_request_logs, traffic_series_from_rollups,
    };

    let (database, path) = test_db().await;
    let now = unix_seconds();
    let end = now.div_euclid(60) * 60 - 60;
    let models = ["alpha", "beta", "gamma", ""];
    let providers = ["p1", "p2", ""];
    let mut rows = Vec::new();
    for index in 0..240_usize {
        let mut row = timed_row(
            index,
            end - (61 * index as i64 + 7),
            models[index % models.len()],
            providers[index % providers.len()],
        );
        row.input = 100 + index as i64 % 7;
        row.output = index as i64 % 5;
        row.cached = (index as i64 % 3) * 10;
        rows.push(row);
    }
    // Cached tokens above the cache-input figure are bounded to it on both paths.
    rows[17].cached = 500;
    let rows_within = |span: i64| {
        rows.iter()
            .filter(|row| row.at >= end - span && row.at < end)
            .count() as i64
    };
    let expected = [3600, 4 * 3600, 24 * 3600].map(rows_within);
    backfill_request_logs(&database, rows).await;

    for (span, expected) in [3600, 4 * 3600, 24 * 3600].into_iter().zip(expected) {
        let window = TrafficWindow::new(end - span, end, now).expect("aligned window");
        let (scan, rolled) = database
            .read(move |txn| {
                Ok::<_, StorageError>((
                    traffic_series_from_request_logs(txn, window)?,
                    traffic_series_from_rollups(txn, window)?,
                ))
            })
            .await
            .expect("read traffic on both paths");
        let scan = serde_json::to_value(scan).expect("serialize scan");
        let rolled = serde_json::to_value(rolled).expect("serialize rollups");
        assert_eq!(
            without_coverage(rolled.clone()),
            without_coverage(scan),
            "window of {span} seconds"
        );
        assert_eq!(rolled["coverage"]["source"], "rollups");
        assert_eq!(traffic_request_total(&rolled), expected, "span {span}");
        assert_eq!(rolled["truncated"], false);
    }

    remove_test_database(&path);
}

#[tokio::test]
async fn traffic_group_cap_admits_the_same_groups_on_both_paths() {
    use super::traffic::{
        TrafficWindow, traffic_series_from_request_logs, traffic_series_from_rollups,
    };

    // 300 models, one request per minute: each minute admits one group, so both
    // paths admit newest-first in the same order and send the oldest 44 to `other`.
    let (database, path) = test_db().await;
    let now = unix_seconds();
    let end = now.div_euclid(60) * 60 - 60;
    let rows = (0..300_usize)
        .map(|index| {
            timed_row(
                index,
                end - 60 * index as i64 - 5,
                &format!("model-{index:03}"),
                "p1",
            )
        })
        .collect::<Vec<_>>();
    backfill_request_logs(&database, rows).await;

    let window = TrafficWindow::new(end - 24 * 3600, end, now).expect("day window");
    let (scan, rolled) = database
        .read(move |txn| {
            Ok::<_, StorageError>((
                traffic_series_from_request_logs(txn, window)?,
                traffic_series_from_rollups(txn, window)?,
            ))
        })
        .await
        .expect("read traffic on both paths");
    let scan = serde_json::to_value(scan).expect("serialize scan");
    let rolled = serde_json::to_value(rolled).expect("serialize rollups");
    assert_eq!(without_coverage(rolled.clone()), without_coverage(scan));
    assert_eq!(traffic_request_total(&rolled), 300);
    // Eight visible groups plus the tail that holds every other group.
    assert_eq!(rolled["requests"].as_array().map(Vec::len), Some(9));

    remove_test_database(&path);
}

#[tokio::test]
async fn traffic_inside_rollup_retention_outlives_request_log_pruning() {
    use super::traffic::{TrafficWindow, traffic_series};

    let (database, path) = test_db().await;
    let now = unix_seconds();
    let end = now.div_euclid(60) * 60 - 60;
    let rows = (0..40_usize)
        .map(|index| timed_row(index, end - 300 * index as i64 - 9, "alpha", "p1"))
        .collect::<Vec<_>>();
    backfill_request_logs(&database, rows).await;

    let window = TrafficWindow::new(end - 24 * 3600, end, now).expect("day window");
    let before = database
        .read(move |txn| traffic_series(txn, window))
        .await
        .expect("read traffic before pruning");
    let before = serde_json::to_value(before).expect("serialize traffic");
    database
        .write(|transaction| {
            transaction.clear(Table::RequestLogs)?;
            transaction.clear(Table::RequestLogIndex)
        })
        .await
        .expect("prune request logs");
    let after = database
        .read(move |txn| traffic_series(txn, window))
        .await
        .expect("read traffic after pruning");
    let after = serde_json::to_value(after).expect("serialize traffic");

    assert_eq!(traffic_request_total(&before), 40);
    assert_eq!(after, before);

    remove_test_database(&path);
}

#[tokio::test]
async fn traffic_window_edges_come_from_the_rollups_inside_retention() {
    use super::traffic::{
        TrafficWindow, traffic_series, traffic_series_from_request_logs,
        traffic_series_from_rollups,
    };

    let (database, path) = test_db().await;
    let now = unix_seconds();
    let end = now.div_euclid(60) * 60 - 60;
    let start = end - 3600;
    // The first row falls ten seconds into the minute the window starts in, before
    // the window itself starts: the request log excludes it, the rollups do not.
    let rows = vec![
        timed_row(0, start + 10, "alpha", "p1"),
        timed_row(1, start + 100, "alpha", "p1"),
        timed_row(2, start + 1000, "beta", "p2"),
    ];
    backfill_request_logs(&database, rows).await;

    let window = TrafficWindow::new(start + 30, end, now).expect("window starting mid-minute");
    let exact = database
        .read(move |txn| traffic_series_from_request_logs(txn, window))
        .await
        .expect("scan traffic");
    let exact = traffic_request_total(&serde_json::to_value(exact).expect("serialize traffic"));
    let whole_minutes = database
        .read(move |txn| traffic_series_from_rollups(txn, window))
        .await
        .expect("read rollups");
    let whole_minutes =
        traffic_request_total(&serde_json::to_value(whole_minutes).expect("serialize traffic"));
    let served = database
        .read(move |txn| traffic_series(txn, window))
        .await
        .expect("read traffic");
    let served = traffic_request_total(&serde_json::to_value(served).expect("serialize traffic"));

    assert_eq!(exact, 2);
    assert_eq!(whole_minutes, 3);
    assert_eq!(served, whole_minutes);

    remove_test_database(&path);
}

#[tokio::test]
async fn traffic_rollup_budget_marks_the_oldest_rows_truncated() {
    use super::traffic::{RollupBudget, TrafficWindow, traffic_series_from_rollups_within};

    let (database, path) = test_db().await;
    let now = unix_seconds();
    let end = now.div_euclid(60) * 60 - 60;
    // Five minutes with two requests each, all for one model and provider.
    let mut rows = Vec::new();
    for minute in 0..5_usize {
        for slot in 0..2_usize {
            rows.push(timed_row(
                minute * 2 + slot,
                end - 60 * minute as i64 - 7 - slot as i64,
                "alpha",
                "p1",
            ));
        }
    }
    backfill_request_logs(&database, rows).await;
    let window = TrafficWindow::new(end - 3600, end, now).expect("window");

    for (budget, expected_total, expected_truncated) in [
        (
            RollupBudget {
                rows: 1_000,
                decodes: 1_000,
            },
            Some(10),
            false,
        ),
        (
            // Two minutes of totals and model rows fill the decode budget; the
            // older minutes are the ones dropped.
            RollupBudget {
                rows: 1_000,
                decodes: 4,
            },
            Some(4),
            true,
        ),
        (
            // The row budget cuts the newest minute's rows, whose kinds decide
            // how many of them are counted, so only the cut is asserted.
            RollupBudget {
                rows: 1,
                decodes: 1_000,
            },
            None,
            true,
        ),
    ] {
        let series = database
            .read(move |txn| traffic_series_from_rollups_within(txn, window, budget))
            .await
            .expect("read traffic under a budget");
        let series = serde_json::to_value(series).expect("serialize traffic");
        assert_eq!(series["truncated"], expected_truncated, "budget {budget:?}");
        let total = traffic_request_total(&series);
        assert!(total <= 10, "budget {budget:?} counted {total}");
        if let Some(expected_total) = expected_total {
            assert_eq!(total, expected_total, "budget {budget:?}");
        }
    }

    remove_test_database(&path);
}

#[tokio::test]
async fn traffic_older_than_rollup_retention_reads_the_request_log() {
    use super::traffic::{TrafficWindow, traffic_series};

    let (database, path) = test_db().await;
    let now = unix_seconds();
    let end = now.div_euclid(60) * 60 - 60;
    // The 40-day row is past the 31-day minute retention, so only the request log holds it.
    let mut rows = vec![timed_row(0, end - 40 * 86_400, "old-model", "p1")];
    rows.extend(
        (1..4_usize).map(|index| timed_row(index, end - 600 * index as i64, "new-model", "p1")),
    );
    backfill_request_logs(&database, rows).await;

    let window = TrafficWindow::new(end - 60 * 86_400, end, now).expect("sixty-day window");
    let series = database
        .read(move |txn| traffic_series(txn, window))
        .await
        .expect("read sixty-day traffic");
    let series = serde_json::to_value(series).expect("serialize traffic");

    assert_eq!(traffic_request_total(&series), 4);
    let old_model_requests: i64 = series["requests"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|segment| segment["model"] == "old-model")
        .flat_map(|segment| segment["points"].as_array().into_iter().flatten())
        .filter_map(|point| point["requests"].as_i64())
        .sum();
    assert_eq!(old_model_requests, 1);

    remove_test_database(&path);
}

#[tokio::test]
async fn traffic_coverage_starts_one_second_after_the_oldest_request_log_entry() {
    use super::traffic::{TrafficWindow, traffic_series_from_request_logs};

    let (database, path) = test_db().await;
    let now = unix_seconds();
    let end = now.div_euclid(60) * 60 - 60;
    // Only request logs from the last ten days remain, so the oldest kept entry is ten days old.
    let oldest = end - 10 * 86_400;
    backfill_request_logs(
        &database,
        vec![
            timed_row(0, oldest, "model", "p1"),
            timed_row(1, end - 3_600, "model", "p1"),
        ],
    )
    .await;

    let ninety_days = TrafficWindow::new(end - 90 * 86_400, end, now).expect("ninety-day window");
    let series = database
        .read(move |txn| traffic_series_from_request_logs(txn, ninety_days))
        .await
        .expect("read ninety-day traffic");
    let series = serde_json::to_value(series).expect("serialize traffic");
    assert_eq!(series["coverage"]["source"], "request_logs");
    assert_eq!(series["coverage"]["covered_from"], oldest + 1);
    assert_eq!(series["coverage"]["complete"], false);

    let two_days = TrafficWindow::new(end - 2 * 86_400, end, now).expect("two-day window");
    let series = database
        .read(move |txn| traffic_series_from_request_logs(txn, two_days))
        .await
        .expect("read two-day traffic");
    let series = serde_json::to_value(series).expect("serialize traffic");
    assert_eq!(series["coverage"]["covered_from"], oldest + 1);
    assert_eq!(series["coverage"]["complete"], true);
    assert_eq!(traffic_request_total(&series), 1);

    remove_test_database(&path);
}

#[tokio::test]
async fn traffic_coverage_is_null_when_the_request_log_is_empty() {
    use super::traffic::{TrafficWindow, traffic_series_from_request_logs};

    let (database, path) = test_db().await;
    let now = unix_seconds();
    let end = now.div_euclid(60) * 60 - 60;
    let window = TrafficWindow::new(end - 7 * 86_400, end, now).expect("seven-day window");
    let series = database
        .read(move |txn| traffic_series_from_request_logs(txn, window))
        .await
        .expect("read traffic of an empty request log");
    let series = serde_json::to_value(series).expect("serialize traffic");
    assert!(series["coverage"]["covered_from"].is_null());
    assert_eq!(series["coverage"]["complete"], false);

    remove_test_database(&path);
}

#[tokio::test]
async fn traffic_coverage_from_rollups_is_complete_unless_a_budget_cuts_rows() {
    use super::traffic::{
        RollupBudget, TrafficWindow, traffic_series_from_rollups,
        traffic_series_from_rollups_within,
    };

    let (database, path) = test_db().await;
    let now = unix_seconds();
    let end = now.div_euclid(60) * 60 - 60;
    backfill_request_logs(
        &database,
        vec![
            timed_row(0, end - 600, "model", "p1"),
            timed_row(1, end - 1_200, "model", "p1"),
        ],
    )
    .await;
    let window = TrafficWindow::new(end - 3_600, end, now).expect("one-hour window");

    let whole = database
        .read(move |txn| traffic_series_from_rollups(txn, window))
        .await
        .expect("read rollup traffic");
    let whole = serde_json::to_value(whole).expect("serialize traffic");
    assert_eq!(whole["coverage"]["source"], "rollups");
    assert_eq!(whole["coverage"]["covered_from"], end - 3_600);
    assert_eq!(whole["coverage"]["complete"], true);

    let budget = RollupBudget {
        rows: 1,
        decodes: 1,
    };
    let cut = database
        .read(move |txn| traffic_series_from_rollups_within(txn, window, budget))
        .await
        .expect("read budgeted rollup traffic");
    let cut = serde_json::to_value(cut).expect("serialize traffic");
    assert_eq!(cut["truncated"], true);
    assert_eq!(cut["coverage"]["complete"], false);

    remove_test_database(&path);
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

/// Seeds one minute of global usage the way finished requests write it: the
/// analytics aggregate and the row-attributed rollup that series read.
fn seed_global_minute(
    transaction: &mut WriteTxn<'_, '_>,
    minute: i64,
    counts: Counts,
    current_minute: i64,
) -> Result<(), StorageError> {
    seed_analytics_minute(transaction, minute, 0, "", counts)?;
    seed_rollup_minute(transaction, minute, KIND_ROWS, "", counts, current_minute)
}

/// Seeds one minute of one API key's usage, as `seed_global_minute` does.
fn seed_api_key_minute(
    transaction: &mut WriteTxn<'_, '_>,
    minute: i64,
    api_key_id: &str,
    counts: Counts,
    current_minute: i64,
) -> Result<(), StorageError> {
    seed_analytics_minute(transaction, minute, 1, api_key_id, counts)?;
    seed_rollup_minute(
        transaction,
        minute,
        KIND_API_KEY_ROWS,
        api_key_id,
        counts,
        current_minute,
    )
}

fn seed_analytics_minute(
    transaction: &mut WriteTxn<'_, '_>,
    minute: i64,
    kind: i64,
    id: &str,
    counts: Counts,
) -> Result<(), StorageError> {
    let key = minute_key(minute, kind, id)?;
    transaction.put(Table::UsageMinutes, &key, &counts_record(counts))?;
    for (window, _) in STATISTICS_RANGES {
        let aggregate_key = window_key(window, kind, id)?;
        update_window_counts(transaction, &aggregate_key, window, kind, id, counts)?;
    }
    Ok(())
}

fn seed_rollup_minute(
    transaction: &mut WriteTxn<'_, '_>,
    minute: i64,
    kind: i64,
    id: &str,
    counts: Counts,
    current_minute: i64,
) -> Result<(), StorageError> {
    let cursors = rollup::ExpiryCursors::load(transaction)?;
    let mut batch = rollup::RollupBatch::default();
    batch.record(
        minute,
        &[rollup::Contribution {
            kind,
            id: id.to_owned(),
            counts,
            series: true,
        }],
        rollup::Direction::Add,
        current_minute,
    )?;
    batch.flush(transaction, &cursors)
}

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
    }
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
    use super::history::{history_cutoff, scan_history, series_spec};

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
