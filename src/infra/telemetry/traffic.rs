use super::history::{MAX_HISTORY_SCAN_ROWS, non_negative_log_value, request_log_created_at};
use crate::infra::{
    db,
    storage::{ReadTxn, Record, StorageError, Table},
};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

const MAX_GROUPS: usize = 256;
const VISIBLE_GROUPS: usize = 8;

#[derive(Clone, Copy)]
pub(crate) struct TrafficWindow {
    start: i64,
    end: i64,
    width: i64,
    count: usize,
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
        Some(Self {
            start,
            end,
            width,
            count,
        })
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
}

pub(crate) fn traffic_series(
    transaction: &ReadTxn<'_, '_>,
    window: TrafficWindow,
) -> Result<TrafficSeries, StorageError> {
    let prefix = db::REQUEST_LOG_INDEX_PREFIX;
    let start = db::format_utc_timestamp(window.start as u64);
    let end = db::format_utc_timestamp(window.end as u64);
    let mut groups = HashMap::<(String, Option<String>), BTreeMap<usize, Volume>>::new();
    let mut other = vec![Volume::default(); window.count];
    let mut scanned = 0;
    let mut truncated = false;
    transaction.for_each_reverse_range::<String, _>(
        Table::RequestLogIndex,
        &format!("{prefix}{start}/"),
        &format!("{prefix}{end}/"),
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
                tokens: non_negative_log_value(&record, "input_tokens")?
                    .saturating_add(non_negative_log_value(&record, "output_tokens")?)
                    .saturating_add(non_negative_log_value(&record, "cached_tokens")?),
            };
            let model = record.text("model")?;
            let provider = record
                .optional_text("provider_id")?
                .filter(|id| !id.is_empty());
            let key = (model.to_owned(), provider.map(str::to_owned));
            if model.is_empty() || (groups.len() == MAX_GROUPS && !groups.contains_key(&key)) {
                other[index].add(volume);
            } else {
                groups
                    .entry(key)
                    .or_default()
                    .entry(index)
                    .or_default()
                    .add(volume);
            }
            Ok(())
        },
    )?;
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
    Ok(TrafficSeries {
        starts: (0..window.count)
            .map(|i| window.start + i as i64 * window.width)
            .collect(),
        requests: select(|volume| volume.requests),
        tokens: select(|volume| volume.tokens),
        truncated,
    })
}
