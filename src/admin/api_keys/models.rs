//! Per-key model usage endpoint and range parsing.
use super::*;

pub(crate) async fn list_api_key_models(
    State(state): State<crate::state::AdminRuntime>,
    Path(id): Path<String>,
    Query(query): Query<ApiKeyModelsQuery>,
) -> ApiResult {
    let exists = state
        .db
        .read({
            let key_id = id.clone();
            move |transaction| transaction.api_key_record(&key_id)
        })
        .await
        .map_err(internal)?
        .is_some();
    if !exists {
        return Err(fail(StatusCode::NOT_FOUND, "API key not found"));
    }
    let (range, minutes) = query.range.parts();
    let result = crate::infra::telemetry::api_key_model_metrics(&state.db, &id, minutes)
        .await
        .map_err(internal)?;
    let rows = result
        .rows
        .into_iter()
        .map(|row| {
            let denominator = row.input_tokens.saturating_add(row.cache_read_tokens);
            let cache_hit_rate = if denominator == 0 {
                0.0
            } else {
                row.cache_read_tokens as f64 / denominator as f64 * 100.0
            };
            json!({
                "model": row.model,
                "provider": row.provider.unwrap_or_default(),
                "requests": row.requests,
                "input_tokens": row.input_tokens,
                "output_tokens": row.output_tokens,
                "cache_read_tokens": row.cache_read_tokens,
                "cache_write_tokens": row.cache_write_tokens,
                "cache_hit_rate": (cache_hit_rate * 10.0).round() / 10.0,
            })
        })
        .collect::<Vec<_>>();
    Ok(Json(
        json!({"key_id": id, "range": range, "models": rows, "truncated": result.truncated}),
    ))
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ApiKeyModelsQuery {
    #[serde(default)]
    pub(super) range: ApiKeyModelsRange,
}

#[derive(Debug, Clone, Copy, Default, Deserialize)]
pub(crate) enum ApiKeyModelsRange {
    #[serde(rename = "1h")]
    OneHour,
    #[serde(rename = "1d")]
    OneDay,
    #[serde(rename = "7d")]
    SevenDays,
    #[default]
    #[serde(rename = "30d")]
    ThirtyDays,
}

impl ApiKeyModelsRange {
    fn parts(self) -> (&'static str, i64) {
        match self {
            Self::OneHour => ("1h", 60),
            Self::OneDay => ("1d", 24 * 60),
            Self::SevenDays => ("7d", 7 * 24 * 60),
            Self::ThirtyDays => ("30d", 30 * 24 * 60),
        }
    }
}

#[cfg(test)]
#[path = "models/tests.rs"]
mod tests;
