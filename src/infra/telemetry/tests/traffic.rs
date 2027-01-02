//! Traffic series from request logs and rollups.

use super::super::rollup::{self};
use super::super::*;
use super::support::*;
use crate::infra::storage::Field;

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
            .read(super::super::rollup::rollups_ready)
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
async fn traffic_series_groups_same_model_by_provider_and_bounds_the_window() {
    use super::super::traffic::{TrafficWindow, traffic_series_from_request_logs};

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
    use super::super::traffic::{TrafficWindow, traffic_series_from_request_logs};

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

#[tokio::test]
async fn traffic_rollups_match_the_request_log_scan_for_aligned_windows() {
    use super::super::traffic::{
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
    use super::super::traffic::{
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
    use super::super::traffic::{TrafficWindow, traffic_series};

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
    use super::super::traffic::{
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
    use super::super::traffic::{RollupBudget, TrafficWindow, traffic_series_from_rollups_within};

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
    use super::super::traffic::{TrafficWindow, traffic_series};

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
    use super::super::traffic::{TrafficWindow, traffic_series_from_request_logs};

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
    use super::super::traffic::{TrafficWindow, traffic_series_from_request_logs};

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
    use super::super::traffic::{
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
