use super::history::{MAX_HISTORY_SCAN_ROWS, request_log_created_at};
use super::rollup::{KIND_MODEL_PROVIDER, KIND_ROWS, TokenFigures, rollups_ready};
use super::windows::{parse_minute_key, record_counts};
use crate::infra::{
    db,
    storage::{ReadTxn, Record, StorageError, Table},
};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

const MAX_GROUPS: usize = 256;
const VISIBLE_GROUPS: usize = 8;
/// Upper bound on the rows one rollup read returns, of every kind.
const MAX_ROLLUP_ROWS: usize = 2_097_152;
/// Upper bound on the totals and model-provider rows one rollup read decodes.
const MAX_ROLLUP_DECODES: usize = 262_144;

type Groups = HashMap<(String, Option<String>), BTreeMap<usize, Volume>>;

#[derive(Clone, Copy)]
pub(crate) struct TrafficWindow {
    start: i64,
    end: i64,
    width: i64,
    count: usize,
    /// Whether every minute of the window is inside the minute rollup retention.
    rollup_covered: bool,
}

impl TrafficWindow {
    pub(crate) fn new(start: i64, end: i64, now: i64) -> Option<Self> {
        let span = end.checked_sub(start)?;
        if start < 0 || end > now || !(60..=90 * 86_400).contains(&span) {
            return None;
        }
        let width = match span {
            ..=3600 => 300,
            3601..=86_400 => 3600,
            86_401..=604_800 => 21_600,
            _ => 86_400,
        };
        let count = usize::try_from((span + width - 1) / width).ok()?;
        let oldest_minute = now.div_euclid(60) - super::MINUTE_RETENTION;
        Some(Self {
            start,
            end,
            width,
            count,
            rollup_covered: start.div_euclid(60) >= oldest_minute,
        })
    }

    /// The bucket of one minute's rows. The first minute can begin before the
    /// window, so its rows count in the first bucket.
    fn bucket_of_minute(&self, minute: i64) -> usize {
        let offset = (minute * 60 - self.start).div_euclid(self.width);
        offset.clamp(0, self.count as i64 - 1) as usize
    }
}

#[derive(Clone, Copy, Default, Serialize)]
struct Volume {
    requests: i64,
    tokens: i64,
}

impl Volume {
    fn add(&mut self, other: Self) {
        self.requests = self.requests.saturating_add(other.requests);
        self.tokens = self.tokens.saturating_add(other.tokens);
    }

    fn subtract(&mut self, other: Self) {
        self.requests = self.requests.saturating_sub(other.requests);
        self.tokens = self.tokens.saturating_sub(other.tokens);
    }
}

#[derive(Default, Serialize)]
struct Segment {
    model: Option<String>,
    provider: Option<String>,
    points: Vec<Volume>,
}

#[derive(Serialize)]
pub(crate) struct TrafficSeries {
    starts: Vec<i64>,
    requests: Vec<Segment>,
    tokens: Vec<Segment>,
    truncated: bool,
    coverage: TrafficCoverage,
}

/// Which requests a series counts, and whether the window is counted in full.
#[derive(Serialize)]
pub(crate) struct TrafficCoverage {
    source: CoverageSource,
    /// Every request from this second on is counted. Null when the request log
    /// holds no entries.
    covered_from: Option<i64>,
    /// Whether the counts are known to include every request in the window. Request
    /// logs that do not reach back to the window start make this false, even when
    /// nothing was pruned.
    complete: bool,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
enum CoverageSource {
    Rollups,
    RequestLogs,
}

impl TrafficCoverage {
    fn rollups(window: TrafficWindow, truncated: bool) -> Self {
        Self {
            source: CoverageSource::Rollups,
            covered_from: Some(window.start),
            complete: !truncated,
        }
    }

    /// Pruning removes the oldest entries first, so every entry newer than the
    /// oldest one kept is present. That oldest second may be partly removed, so
    /// coverage starts one second after it.
    fn request_logs(oldest_kept: Option<i64>, window: TrafficWindow, truncated: bool) -> Self {
        let covered_from = oldest_kept.map(|second| second.saturating_add(1));
        Self {
            source: CoverageSource::RequestLogs,
            covered_from,
            complete: covered_from.is_some_and(|from| from <= window.start) && !truncated,
        }
    }
}

/// Traffic for a window. A window inside the minute rollup retention is counted
/// from the rollups, whose totals outlive request-log pruning. An older window
/// scans the request log, which pruning bounds and the scan cap cuts.
pub(crate) fn traffic_series(
    transaction: &ReadTxn<'_, '_>,
    window: TrafficWindow,
) -> Result<TrafficSeries, StorageError> {
    if window.rollup_covered && rollups_ready(transaction)? {
        return traffic_series_from_rollups(transaction, window);
    }
    traffic_series_from_request_logs(transaction, window)
}

fn request_log_bounds(window: TrafficWindow) -> (String, String) {
    let prefix = db::REQUEST_LOG_INDEX_PREFIX;
    let start = crate::support::calendar::format_utc_timestamp(window.start as u64);
    let end = crate::support::calendar::format_utc_timestamp(window.end as u64);
    (format!("{prefix}{start}/"), format!("{prefix}{end}/"))
}

/// Traffic counted one request-log row at a time, up to the scan cap.
pub(crate) fn traffic_series_from_request_logs(
    transaction: &ReadTxn<'_, '_>,
    window: TrafficWindow,
) -> Result<TrafficSeries, StorageError> {
    let (start, end) = request_log_bounds(window);
    let mut groups = Groups::new();
    let mut other = vec![Volume::default(); window.count];
    let mut scanned = 0;
    let mut truncated = false;
    transaction.for_each_reverse_range::<String, _>(
        Table::RequestLogIndex,
        &start,
        &end,
        MAX_HISTORY_SCAN_ROWS + 1,
        |index_key, id| {
            if scanned == MAX_HISTORY_SCAN_ROWS {
                truncated = true;
                return Ok(());
            }
            scanned += 1;
            let timestamp = request_log_created_at(index_key)?;
            let record = transaction
                .get::<Record>(Table::RequestLogs, &id)?
                .ok_or_else(|| {
                    StorageError::Invalid("request log index points to a missing record".to_owned())
                })?;
            let index = ((timestamp - window.start) / window.width) as usize;
            if index >= window.count {
                return Err(StorageError::Invalid(
                    "request log is outside the traffic window".to_owned(),
                ));
            }
            let volume = Volume {
                requests: 1,
                tokens: TokenFigures::read(&record)?.total(),
            };
            let model = record.text("model")?;
            let provider = record
                .optional_text("provider_id")?
                .filter(|id| !id.is_empty());
            let key = (model.to_owned(), provider.map(str::to_owned));
            if model.is_empty() || (groups.len() == MAX_GROUPS && !groups.contains_key(&key)) {
                other[index].add(volume);
            } else {
                admit(&mut groups, key, index, volume);
            }
            Ok(())
        },
    )?;
    let oldest_kept = oldest_request_log_second(transaction)?;
    let coverage = TrafficCoverage::request_logs(oldest_kept, window, truncated);
    Ok(finish(window, groups, other, truncated, coverage))
}

/// The second of the oldest request-log entry kept, from the first key of the
/// time index. Reads in the same snapshot as the scan it qualifies.
fn oldest_request_log_second(transaction: &ReadTxn<'_, '_>) -> Result<Option<i64>, StorageError> {
    let oldest = transaction.scan_prefix::<String>(
        Table::RequestLogIndex,
        db::REQUEST_LOG_INDEX_PREFIX,
        1,
    )?;
    oldest
        .first()
        .map(|(index_key, _)| request_log_created_at(index_key))
        .transpose()
}

/// Limits on one rollup read. A read that reaches a limit drops its oldest rows
/// and marks the series truncated.
#[derive(Clone, Copy, Debug)]
pub(crate) struct RollupBudget {
    pub(crate) rows: usize,
    pub(crate) decodes: usize,
}

/// Traffic counted from the minute rollups. One reverse range read covers the
/// window's minute keys and decodes only each minute's totals row (kind 05) and
/// model-provider rows (kind 09). Its cost follows the rows the window holds, so
/// a minute without traffic costs nothing. A minute counts whole: a window that
/// starts or ends inside a minute counts that minute in full.
pub(crate) fn traffic_series_from_rollups(
    transaction: &ReadTxn<'_, '_>,
    window: TrafficWindow,
) -> Result<TrafficSeries, StorageError> {
    let budget = RollupBudget {
        rows: MAX_ROLLUP_ROWS,
        decodes: MAX_ROLLUP_DECODES,
    };
    traffic_series_from_rollups_within(transaction, window, budget)
}

pub(crate) fn traffic_series_from_rollups_within(
    transaction: &ReadTxn<'_, '_>,
    window: TrafficWindow,
    budget: RollupBudget,
) -> Result<TrafficSeries, StorageError> {
    let first_minute = window.start.div_euclid(60);
    let end_minute = (window.end + 59).div_euclid(60);
    let mut groups = Groups::new();
    let mut rows = vec![Volume::default(); window.count];
    let mut truncated = false;
    let mut read = 0;
    let mut decoded = 0;
    transaction.for_each_reverse_range_where::<Record, _, _>(
        Table::UsageMinutes,
        &format!("{first_minute:020}/"),
        &format!("{end_minute:020}/"),
        budget.rows + 1,
        |key| {
            // Keys come newest first, so the row past the row budget is the oldest.
            read += 1;
            if read > budget.rows {
                truncated = true;
                return Ok(false);
            }
            let kind = kind_of(key)?;
            if kind != KIND_ROWS && kind != KIND_MODEL_PROVIDER {
                return Ok(false);
            }
            if decoded == budget.decodes {
                truncated = true;
                return Ok(false);
            }
            decoded += 1;
            Ok(true)
        },
        |key, record| {
            let (minute, kind, id) = parse_minute_key(key)?;
            let index = window.bucket_of_minute(minute);
            if kind == KIND_ROWS {
                rows[index].add(rollup_volume(&record)?);
                return Ok(());
            }
            let (provider, model) = id.split_once('/').unwrap_or(("", id.as_str()));
            if model.is_empty() {
                return Ok(());
            }
            let group = (
                model.to_owned(),
                (!provider.is_empty()).then(|| provider.to_owned()),
            );
            if groups.len() == MAX_GROUPS && !groups.contains_key(&group) {
                return Ok(());
            }
            admit(&mut groups, group, index, rollup_volume(&record)?);
            Ok(())
        },
    )?;
    // Requests outside every admitted group, such as those without a model,
    // are the minute totals minus the groups.
    let mut other = rows;
    for buckets in groups.values() {
        for (&index, &volume) in buckets {
            other[index].subtract(volume);
        }
    }
    let coverage = TrafficCoverage::rollups(window, truncated);
    Ok(finish(window, groups, other, truncated, coverage))
}

/// The kind of a minute key, read from its second field without allocating.
fn kind_of(key: &str) -> Result<i64, StorageError> {
    key.split('/')
        .nth(1)
        .and_then(|kind| kind.parse::<i64>().ok())
        .ok_or_else(|| StorageError::Invalid("statistics dimension key is malformed".to_owned()))
}

fn rollup_volume(record: &Record) -> Result<Volume, StorageError> {
    let counts = record_counts(record)?;
    Ok(Volume {
        requests: counts.requests,
        tokens: counts
            .input_tokens
            .saturating_add(counts.output_tokens)
            .saturating_add(counts.cached_tokens),
    })
}

fn admit(groups: &mut Groups, key: (String, Option<String>), index: usize, volume: Volume) {
    groups
        .entry(key)
        .or_default()
        .entry(index)
        .or_default()
        .add(volume);
}

fn finish(
    window: TrafficWindow,
    groups: Groups,
    other: Vec<Volume>,
    truncated: bool,
    coverage: TrafficCoverage,
) -> TrafficSeries {
    let mut groups: Vec<_> = groups
        .into_iter()
        .map(|(key, buckets)| {
            let totals = buckets.values().fold(Volume::default(), |mut sum, value| {
                sum.add(*value);
                sum
            });
            (key, buckets, totals)
        })
        .collect();
    let mut select = |measure: fn(Volume) -> i64| {
        groups.sort_unstable_by(|a, b| measure(b.2).cmp(&measure(a.2)).then_with(|| a.0.cmp(&b.0)));
        let mut tail = other.clone();
        let mut segments = Vec::new();
        for (index, ((model, provider), buckets, totals)) in groups.iter().enumerate() {
            if measure(*totals) == 0 {
                break;
            }
            if index < VISIBLE_GROUPS {
                let mut points = vec![Volume::default(); window.count];
                for (&index, &point) in buckets {
                    points[index] = point;
                }
                segments.push(Segment {
                    model: Some(model.clone()),
                    provider: provider.clone(),
                    points,
                });
            } else {
                for (&index, &point) in buckets {
                    tail[index].add(point);
                }
            }
        }
        if tail.iter().any(|point| measure(*point) > 0) {
            segments.push(Segment {
                points: tail,
                ..Segment::default()
            });
        }
        segments
    };
    TrafficSeries {
        starts: (0..window.count)
            .map(|i| window.start + i as i64 * window.width)
            .collect(),
        requests: select(|volume| volume.requests),
        tokens: select(|volume| volume.tokens),
        truncated,
        coverage,
    }
}
