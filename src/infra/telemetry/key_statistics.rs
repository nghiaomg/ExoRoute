//! Key-holder views of one API key's statistics snapshot. The key portal and
//! the MCP usage tool read the same fields, so both report the same figures.
//! Telemetry-wide counters in the snapshot (drop counts, collection start) are
//! left out: they describe every key, not the caller.

use serde_json::{Value, json};

/// Totals for the snapshot's window.
pub(crate) fn key_statistics_summary(snapshot: &Value) -> Value {
    let number = |field: &str| -> i64 { snapshot.get(field).and_then(Value::as_i64).unwrap_or(0) };
    let input_tokens = number("input_tokens");
    let output_tokens = number("output_tokens");
    let cached_tokens = number("cached_tokens");
    json!({
        "total_requests": number("total_requests"),
        "success_requests": number("successes"),
        "failed_requests": number("failures"),
        "success_rate": snapshot.get("success_rate").and_then(Value::as_f64).unwrap_or(0.0),
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "cached_tokens": cached_tokens,
        "total_tokens": input_tokens.saturating_add(output_tokens).saturating_add(cached_tokens),
        "total_cost_micro_usd": snapshot
            .get("cost")
            .and_then(|cost| cost.get("cost_micro_usd"))
            .and_then(Value::as_i64)
            .unwrap_or(0),
        "avg_latency_ms": snapshot.get("average_latency_ms").and_then(Value::as_f64).unwrap_or(0.0),
    })
}

/// One row per model and provider in the snapshot's breakdown.
pub(crate) fn key_statistics_models(snapshot: &Value) -> Vec<Value> {
    snapshot
        .get("model_breakdown")
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter()
                .map(|row| {
                    let average_latency_ms = row
                        .get("average_latency_ms")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0);
                    let input_tokens = row.get("input_tokens").and_then(Value::as_i64).unwrap_or(0);
                    let output_tokens = row.get("output_tokens").and_then(Value::as_i64).unwrap_or(0);
                    let cached_tokens = row.get("cached_tokens").and_then(Value::as_i64).unwrap_or(0);
                    json!({
                        "model": row.get("model").and_then(Value::as_str).unwrap_or(""),
                        "provider": row.get("provider").and_then(Value::as_str).unwrap_or(""),
                        "requests": row.get("requests").and_then(Value::as_i64).unwrap_or(0),
                        "failed": row.get("failures").and_then(Value::as_i64).unwrap_or(0),
                        "input_tokens": input_tokens,
                        "output_tokens": output_tokens,
                        "cached_tokens": cached_tokens,
                        "total_tokens": input_tokens
                            .saturating_add(output_tokens)
                            .saturating_add(cached_tokens),
                        "cost_micro_usd": row.get("cost_micro_usd").and_then(Value::as_i64).unwrap_or(0),
                        "avg_latency_ms": average_latency_ms,
                    })
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default()
}
