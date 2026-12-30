use super::{
    KIND_API_KEY_LATENCY, KIND_API_KEY_MODEL_PROVIDER, KIND_API_KEY_PROVIDER, KIND_API_KEY_ROUTE,
    KIND_API_KEY_ROWS, KIND_API_KEY_STATUS, KIND_LATENCY, KIND_MODEL_PROVIDER, KIND_PROVIDER,
    KIND_ROUTE, KIND_ROWS, KIND_STATUS, LATENCY_BUCKETS, series_key, series_prefix,
};
use crate::infra::{
    storage::{Field, ReadTxn, Record, StorageError, Table},
    telemetry::{
        MINUTE_RETENTION,
        aggregate::Counts,
        history::{
            GroupCounts, HistoryScan, MAX_HISTORY_MODEL_ROWS, MAX_HISTORY_PROVIDER_ROWS,
            MAX_HISTORY_ROUTE_ROWS, MAX_HISTORY_STATUS_ROWS, SeriesSpec, latency_summary,
            model_row, provider_row, route_row, series_index, series_point, status_row,
        },
        record_counts, window_key,
    },
};

/// Rows one dimension read may visit. Bounds the work one statistics request
/// does however many providers, routes or models exist.
const MAX_DIMENSION_READ_ROWS: usize = 4_096;
/// Window of the spend and budget reads, in minutes.
const THIRTY_DAY_MINUTES: i64 = 30 * 24 * 60;

/// Which requests a rollup read covers: every request, or one API key's.
#[derive(Clone, Copy)]
pub(crate) enum Scope<'a> {
    Global,
    ApiKey(&'a str),
}

/// One dimension group: its identifier with the scope prefix removed, and counts.
type Group = (String, Counts);

/// Groups of one dimension in one window, ranked by requests.
#[derive(Default)]
struct Ranked {
    groups: Vec<Group>,
    truncated: bool,
    /// Requests across every group read, before the output cap.
    requests: i64,
}

/// The rollup aggregates of one scope and window.
struct WindowView {
    totals: Counts,
    latency_buckets: [i64; LATENCY_BUCKETS],
    providers: Ranked,
    statuses: Ranked,
    models: Ranked,
    routes: Ranked,
    series: Vec<Counts>,
}

/// Builds the same `HistoryScan` the request-log scan builds, from rollups.
pub(crate) fn rollup_history_scan(
    transaction: &ReadTxn<'_, '_>,
    scope: Scope<'_>,
    window_minutes: i64,
    series: SeriesSpec,
) -> Result<HistoryScan, StorageError> {
    let view = read_window_view(transaction, scope, window_minutes)?;
    let totals = GroupCounts::from_counts(&view.totals);

    let models = view
        .models
        .groups
        .iter()
        .map(|(id, counts)| {
            let (provider, model) = id.split_once('/').unwrap_or(("", id.as_str()));
            model_row(
                model,
                (!provider.is_empty()).then_some(provider),
                &GroupCounts::from_counts(counts),
            )
        })
        .collect();

    let mut routes = Vec::with_capacity(view.routes.groups.len());
    for (route_id, counts) in &view.routes.groups {
        let alias = route_alias(transaction, route_id)?;
        routes.push(route_row(
            route_id,
            &alias,
            &GroupCounts::from_counts(counts),
        ));
    }
    // Requests without a route are not in any route group.
    let routes_incomplete = view.routes.requests < totals.requests;

    let providers = view
        .providers
        .groups
        .iter()
        .map(|(id, counts)| {
            provider_row(
                (!id.is_empty()).then_some(id.as_str()),
                &GroupCounts::from_counts(counts),
            )
        })
        .collect();

    let statuses = view
        .statuses
        .groups
        .iter()
        .map(|(id, counts)| {
            let status = id.parse::<i64>().map_err(|_| {
                StorageError::Invalid("statistics status key is malformed".to_owned())
            })?;
            Ok(status_row(status, &GroupCounts::from_counts(counts)))
        })
        .collect::<Result<Vec<_>, StorageError>>()?;

    let points = (0..series.bucket_count)
        .map(|index| {
            let offset = series
                .bucket_seconds
                .saturating_mul((series.bucket_count - index) as i64);
            let start = series.end_seconds.saturating_sub(offset).max(0);
            let bucket = view.series.get(index).copied().unwrap_or_default();
            series_point(start, &GroupCounts::from_counts(&bucket))
        })
        .collect();

    let mut cost = serde_json::json!({ "requests": totals.requests });
    for (name, field) in totals.cost_fields() {
        cost[name] = field;
    }

    Ok(HistoryScan {
        models,
        models_truncated: view.models.truncated,
        routes,
        routes_truncated: view.routes.truncated || routes_incomplete,
        routes_incomplete,
        providers,
        providers_truncated: view.providers.truncated,
        statuses,
        statuses_truncated: view.statuses.truncated,
        series: points,
        latency: latency_summary(&view.latency_buckets, &totals),
        cost,
        logged_requests: totals.requests,
        scan_truncated: false,
    })
}

/// Whether the rebuild has attributed every row in the rollup horizon.
pub(crate) fn rollups_ready(transaction: &ReadTxn<'_, '_>) -> Result<bool, StorageError> {
    Ok(matches!(
        transaction
            .get::<Record>(Table::StatisticsState, "singleton")?
            .as_ref()
            .and_then(|record| record.field("rollup_ready")),
        Some(Field::Bool(true))
    ))
}

/// One API key's totals over `window_minutes`, zero when it has no requests.
pub(crate) fn api_key_window_totals(
    transaction: &ReadTxn<'_, '_>,
    api_key_id: &str,
    window_minutes: i64,
) -> Result<Counts, StorageError> {
    Ok(
        read_group(transaction, window_minutes, KIND_API_KEY_ROWS, api_key_id)?
            .map(|(_, counts)| counts)
            .unwrap_or_default(),
    )
}

/// API-key spend over the 30-day window, or `None` while the rebuild is pending
/// or the ID cannot name a rollup key. The caller then uses the scan path.
pub(crate) fn api_key_rollup_spend(
    transaction: &ReadTxn<'_, '_>,
    api_key_id: &str,
) -> Result<Option<u64>, StorageError> {
    if api_key_id.is_empty() || api_key_id.contains('/') || !rollups_ready(transaction)? {
        return Ok(None);
    }
    let totals = api_key_window_totals(transaction, api_key_id, THIRTY_DAY_MINUTES)?;
    Ok(Some(totals.cost_micro_usd.max(0) as u64))
}

fn read_window_view(
    transaction: &ReadTxn<'_, '_>,
    scope: Scope<'_>,
    window_minutes: i64,
) -> Result<WindowView, StorageError> {
    let (totals_kind, totals_id) = match scope {
        Scope::Global => (KIND_ROWS, String::new()),
        Scope::ApiKey(key) => (KIND_API_KEY_ROWS, key.to_owned()),
    };
    let totals = read_group(transaction, window_minutes, totals_kind, &totals_id)?
        .map(|(_, counts)| counts)
        .unwrap_or_default();
    let (provider_kind, status_kind, latency_kind, model_kind, route_kind, prefix) = match scope {
        Scope::Global => (
            KIND_PROVIDER,
            KIND_STATUS,
            KIND_LATENCY,
            KIND_MODEL_PROVIDER,
            KIND_ROUTE,
            String::new(),
        ),
        Scope::ApiKey(key) => (
            KIND_API_KEY_PROVIDER,
            KIND_API_KEY_STATUS,
            KIND_API_KEY_LATENCY,
            KIND_API_KEY_MODEL_PROVIDER,
            KIND_API_KEY_ROUTE,
            format!("{key}/"),
        ),
    };
    let providers = ranked_groups(
        transaction,
        window_minutes,
        provider_kind,
        &prefix,
        MAX_HISTORY_PROVIDER_ROWS,
    )?;
    let statuses = ranked_groups(
        transaction,
        window_minutes,
        status_kind,
        &prefix,
        MAX_HISTORY_STATUS_ROWS,
    )?;
    let models = ranked_groups(
        transaction,
        window_minutes,
        model_kind,
        &prefix,
        MAX_HISTORY_MODEL_ROWS,
    )?;
    let routes = ranked_groups(
        transaction,
        window_minutes,
        route_kind,
        &prefix,
        MAX_HISTORY_ROUTE_ROWS,
    )?;
    let mut latency_buckets = [0_i64; LATENCY_BUCKETS];
    for (id, counts) in scoped_rows(
        transaction,
        window_minutes,
        latency_kind,
        &prefix,
        LATENCY_BUCKETS,
    )? {
        if let Some(bucket) = id
            .parse::<usize>()
            .ok()
            .filter(|bucket| *bucket < LATENCY_BUCKETS)
        {
            latency_buckets[bucket] = latency_buckets[bucket].saturating_add(counts.requests);
        }
    }
    let series = scan_series(transaction, totals_kind, &totals_id, window_minutes)?;
    Ok(WindowView {
        totals,
        latency_buckets,
        providers,
        statuses,
        models,
        routes,
        series,
    })
}

fn read_group(
    transaction: &ReadTxn<'_, '_>,
    window_minutes: i64,
    kind: i64,
    id: &str,
) -> Result<Option<Group>, StorageError> {
    let key = window_key(window_minutes, kind, id)?;
    Ok(transaction
        .get::<Record>(Table::UsageWindows, &key)?
        .map(|record| record_counts(&record))
        .transpose()?
        .map(|counts| (id.to_owned(), counts)))
}

/// Groups of `kind` under `prefix` in one window, as `(id, counts)` with the
/// prefix removed from the identifier. Reads at most `limit` records.
fn scoped_rows(
    transaction: &ReadTxn<'_, '_>,
    window_minutes: i64,
    kind: i64,
    prefix: &str,
    limit: usize,
) -> Result<Vec<Group>, StorageError> {
    let scan_prefix = format!("{window_minutes:05}/{kind:02}/{prefix}");
    let rows = transaction.scan_prefix::<Record>(Table::UsageWindows, &scan_prefix, limit)?;
    let mut groups = Vec::with_capacity(rows.len());
    for (key, record) in rows {
        let Some(id) = key.strip_prefix(&scan_prefix) else {
            continue;
        };
        let counts = record_counts(&record)?;
        if counts.requests > 0 && !id.is_empty() {
            groups.push((id.to_owned(), counts));
        }
    }
    Ok(groups)
}

/// Reads a dimension's groups, ranks them by requests then identifier, and
/// keeps the head that the history view can show.
fn ranked_groups(
    transaction: &ReadTxn<'_, '_>,
    window_minutes: i64,
    kind: i64,
    prefix: &str,
    keep: usize,
) -> Result<Ranked, StorageError> {
    let mut groups = scoped_rows(
        transaction,
        window_minutes,
        kind,
        prefix,
        MAX_DIMENSION_READ_ROWS,
    )?;
    let read_limited = groups.len() == MAX_DIMENSION_READ_ROWS;
    let requests = groups.iter().fold(0_i64, |sum, (_, counts)| {
        sum.saturating_add(counts.requests)
    });
    groups.sort_by(|left, right| {
        right
            .1
            .requests
            .cmp(&left.1.requests)
            .then_with(|| left.0.cmp(&right.0))
    });
    let truncated = read_limited || groups.len() > keep;
    groups.truncate(keep);
    Ok(Ranked {
        groups,
        truncated,
        requests,
    })
}

/// Per-bucket counts of one series dimension over `window_minutes`, read from
/// the dimension's own range in `UsageSeriesMinutes`.
fn scan_series(
    transaction: &ReadTxn<'_, '_>,
    kind: i64,
    id: &str,
    window_minutes: i64,
) -> Result<Vec<Counts>, StorageError> {
    let series = super::super::history::series_spec(window_minutes);
    let mut buckets = vec![Counts::default(); series.bucket_count];
    if series.bucket_count == 0 || series.bucket_seconds <= 0 {
        return Ok(buckets);
    }
    let span_seconds = series
        .bucket_seconds
        .saturating_mul(series.bucket_count as i64);
    let cutoff_minute = series.end_seconds.saturating_sub(span_seconds).max(0) / 60;
    let current_minute = series.end_seconds / 60;
    let prefix = series_prefix(kind, id);
    let after = (cutoff_minute > 0).then(|| series_key(cutoff_minute - 1, kind, id));
    let rows = transaction.scan_prefix_after::<Record>(
        Table::UsageSeriesMinutes,
        &prefix,
        after.as_deref(),
        MINUTE_RETENTION as usize + 1,
    )?;
    for (key, record) in rows {
        let Some(minute) = key
            .strip_prefix(&prefix)
            .and_then(|suffix| suffix.parse::<i64>().ok())
        else {
            continue;
        };
        if minute > current_minute {
            break;
        }
        if minute < cutoff_minute {
            continue;
        }
        if let Some(index) = series_index(minute.saturating_mul(60), series)
            && let Some(bucket) = buckets.get_mut(index)
        {
            *bucket = bucket.add(record_counts(&record)?);
        }
    }
    Ok(buckets)
}

/// The alias a route ID currently has, falling back to the ID for routes that
/// no longer exist, so history keeps naming the route it recorded.
fn route_alias(transaction: &ReadTxn<'_, '_>, route_id: &str) -> Result<String, StorageError> {
    let Some(record) = transaction.get::<Record>(Table::Routes, route_id)? else {
        return Ok(route_id.to_owned());
    };
    Ok(record
        .optional_text("name")?
        .filter(|name| !name.is_empty())
        .unwrap_or(route_id)
        .to_owned())
}
