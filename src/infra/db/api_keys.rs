//! Gateway API-key predicates shared by gateway auth and the key portal.

use crate::infra::{db::fields::api_key_fields as f, storage::Record};

pub fn parse_rfc3339_epoch(value: &str) -> Option<i64> {
    let bytes = value.as_bytes();
    if bytes.len() < 20 {
        return None;
    }
    let digits = |from: usize, to: usize| -> Option<i64> {
        let slice = value.get(from..to)?;
        if !slice.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        slice.parse::<i64>().ok()
    };
    if bytes[4] != b'-'
        || bytes[7] != b'-'
        || bytes[10] != b'T'
        || bytes[13] != b':'
        || bytes[16] != b':'
    {
        return None;
    }
    let year = digits(0, 4)?;
    let month = digits(5, 7)?;
    let day = digits(8, 10)?;
    let hour = digits(11, 13)?;
    let minute = digits(14, 16)?;
    let second = digits(17, 19)?;
    if !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
        || hour > 23
        || minute > 59
        || second > 59
    {
        return None;
    }
    let mut index = 19;
    if bytes.get(index) == Some(&b'.') {
        index += 1;
        let start = index;
        while bytes.get(index).is_some_and(|b| b.is_ascii_digit()) {
            index += 1;
        }
        if index == start {
            return None;
        }
    }
    let offset_seconds = match bytes.get(index) {
        Some(b'Z') | Some(b'z') if index + 1 == bytes.len() => 0,
        Some(b'+') | Some(b'-') => {
            let sign = if bytes[index] == b'+' { 1 } else { -1 };
            if index + 6 != bytes.len()
                || bytes[index + 3] != b':'
                || !bytes[index + 1..index + 3]
                    .iter()
                    .all(|b| b.is_ascii_digit())
                || !bytes[index + 4..index + 6]
                    .iter()
                    .all(|b| b.is_ascii_digit())
            {
                return None;
            }
            let hours = value.get(index + 1..index + 3)?.parse::<i64>().ok()?;
            let minutes = value.get(index + 4..index + 6)?.parse::<i64>().ok()?;
            if hours > 23 || minutes > 59 {
                return None;
            };
            sign * (hours * 3600 + minutes * 60)
        }
        _ => return None,
    };
    let year_adj = year - i64::from(month <= 2);
    let era = if year_adj >= 0 {
        year_adj
    } else {
        year_adj - 399
    } / 400;
    let yoe = year_adj - era * 400;
    let mp = month + if month > 2 { -3 } else { 9 };
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some(days * 86400 + hour * 3600 + minute * 60 + second - offset_seconds)
}

pub fn api_key_is_expired(record: &Record) -> bool {
    match record.optional_text(f::EXPIRES_AT) {
        Ok(Some(value)) => {
            parse_rfc3339_epoch(value).is_none_or(|e| e <= crate::support::time::unix_seconds())
        }
        Ok(None) => false,
        Err(_) => true,
    }
}

pub fn api_key_spent_cost_cached(record: &Record) -> u64 {
    record
        .optional_integer(f::SPENT_COST_MICRO_USD)
        .ok()
        .flatten()
        .unwrap_or(0)
        .max(0) as u64
}

pub async fn api_key_spent_cost(
    db: &crate::infra::storage::Database,
    telemetry: &crate::infra::telemetry::Telemetry,
    key_id: &str,
) -> u64 {
    match crate::infra::telemetry::api_key_statistics_snapshot(
        db,
        key_id,
        "30d",
        30 * 24 * 60,
        telemetry,
    )
    .await
    {
        Ok(snapshot) => snapshot
            .get("cost")
            .and_then(|c| {
                c.get("cost_reported_micro_usd")
                    .or_else(|| c.get("cost_micro_usd"))
            })
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(0)
            .max(0) as u64,
        Err(_) => 0,
    }
}

pub async fn api_key_spent_cost_micros(
    db: &crate::infra::storage::Database,
    telemetry: &crate::infra::telemetry::Telemetry,
    key_id: &str,
) -> u64 {
    api_key_spent_cost(db, telemetry, key_id).await
}

pub async fn recent_requests_total(
    db: &crate::infra::storage::Database,
    key_id: &str,
) -> Result<u64, crate::infra::storage::StorageError> {
    use crate::infra::storage::{Record, Table};
    let key_id = key_id.to_owned();
    db.read(move |transaction| {
        let prefix = crate::infra::db::keys::request_log_api_key_index_prefix(&key_id)?;
        let page = transaction.scan_prefix_reverse_after::<String>(
            Table::RequestLogIndex,
            &prefix,
            None,
            512,
        )?;
        let mut total = 0u64;
        for (_, id) in &page {
            if let Some(record) = transaction.get::<Record>(Table::RequestLogs, id)? {
                if record.optional_text("api_key_id")? == Some(key_id.as_str()) {
                    total += 1;
                }
            }
        }
        Ok(total)
    })
    .await
}
