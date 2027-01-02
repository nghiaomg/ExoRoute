//! The telemetry writer: shutdown, queue pressure and persistence.

use super::super::*;
use super::support::*;
use crate::infra::storage::Field;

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
        first_output_ms: None,
        records_attempt: true,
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
        first_output_ms: None,
        records_attempt: true,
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
        first_output_ms: None,
        records_attempt: true,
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
