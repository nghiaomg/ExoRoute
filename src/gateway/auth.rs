use super::*;
use crate::{
    admin::key_portal::{api_key_is_expired, api_key_spent_cost},
    security::api_key_scope::ApiKeyScope,
};
use std::sync::Arc;

/// An authenticated gateway client: the key ID used for attribution and the
/// parsed access scope enforced before any upstream dispatch.
pub(super) struct AuthenticatedClient {
    pub(super) key_id: String,
    pub(super) scope: Arc<ApiKeyScope>,
}

pub(super) async fn authenticate_client(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<AuthenticatedClient, Box<Response>> {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .or_else(|| headers.get("x-api-key").and_then(|h| h.to_str().ok()));
    let Some(token) = token else {
        return Err(Box::new(gateway_error(
            StatusCode::UNAUTHORIZED,
            "gateway API key required",
        )));
    };
    if token.is_empty() || token.len() > 4096 {
        return Err(Box::new(gateway_error(
            StatusCode::UNAUTHORIZED,
            "invalid gateway API key",
        )));
    }
    let candidate = token_hash(token);
    let token_index = format!("token/{}", hex_bytes(&candidate));
    let lookup_hash = candidate.to_vec();
    let authenticated = state
        .db
        .read(move |transaction| {
            let Some(id) = transaction.get::<String>(Table::ApiKeyTokenIndex, &token_index)? else {
                return Ok(None);
            };
            let Some(record) = transaction.get::<Record>(Table::ApiKeys, &id)? else {
                return Err(StorageError::Invalid(
                    "API key token index points to a missing key".to_owned(),
                ));
            };
            if !record.boolean("enabled")? || !secure_eq(record.bytes("token_hash")?, &lookup_hash)
            {
                return Ok(None);
            }
            // The scope is parsed before the key is accepted so a corrupt
            // record fails closed instead of granting unrestricted access.
            let scope = ApiKeyScope::from_record(&record)?;
            let max_cost = record
                .optional_integer("max_cost_micro_usd")?
                .and_then(|value| u64::try_from(value).ok());
            Ok(Some((id, scope, max_cost, api_key_is_expired(&record))))
        })
        .await
        .map_err(gateway_database_error)?;
    let Some((key_id, scope, max_cost, expired)) = authenticated else {
        return Err(Box::new(gateway_error(
            StatusCode::UNAUTHORIZED,
            "invalid gateway API key",
        )));
    };
    if expired {
        return Err(Box::new(gateway_error(
            StatusCode::UNAUTHORIZED,
            "API key expired",
        )));
    }
    if let Some(cap) = max_cost.filter(|cap| *cap > 0)
        && api_key_spent_cost(state, &key_id).await >= cap
    {
        return Err(Box::new(gateway_error(
            StatusCode::FORBIDDEN,
            "API key budget exceeded",
        )));
    }
    // `last_used_at` is an administrative hint; throttle writes so it does not
    // turn every accepted gateway request into a serialized LMDB writer.
    if API_KEY_LAST_USED_UPDATES.check(&key_id).allowed {
        let update_id = key_id.clone();
        let timestamp = crate::infra::db::utc_timestamp_now().map_err(gateway_database_error)?;
        if let Err(error) = state
            .db
            .write(move |transaction| {
                let Some(mut record) = transaction.get::<Record>(Table::ApiKeys, &update_id)?
                else {
                    return Ok(());
                };
                record.insert("last_used_at", Field::Text(timestamp.clone()));
                transaction.put(Table::ApiKeys, &update_id, &record)
            })
            .await
        {
            tracing::debug!(%error, api_key_id = %key_id, "could not persist API key usage timestamp");
        }
    }
    Ok(AuthenticatedClient {
        key_id,
        scope: Arc::new(scope),
    })
}

fn hex_bytes(value: &[u8]) -> String {
    let mut encoded = String::with_capacity(value.len().saturating_mul(2));
    for byte in value {
        use std::fmt::Write as _;
        let _ = write!(encoded, "{byte:02x}");
    }
    encoded
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        state::RequestLogRecord,
        support::test_support::{TestDatabase, seed_api_key},
    };
    use axum::body::to_bytes;

    async fn body_text(response: Response) -> String {
        let bytes = to_bytes(response.into_body(), 4096)
            .await
            .expect("auth error body");
        String::from_utf8(bytes.to_vec()).expect("utf8")
    }

    fn headers(token: &str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {token}").parse().expect("header value"),
        );
        headers
    }

    #[tokio::test]
    async fn expired_key_is_rejected_before_budget_check() {
        let database = TestDatabase::open().await;
        let state = AppState::new(database.config(), database.db.clone());
        seed_api_key(&database.db, "key-a", "Key A", "exo_test")
            .await
            .expect("seed key");
        let key_id = "key-a".to_owned();
        state
            .db
            .write(move |transaction| {
                let mut record = transaction
                    .get::<Record>(Table::ApiKeys, &key_id)?
                    .expect("key exists");
                record.insert("expires_at", Field::Text("2020-01-01T00:00:00Z".to_owned()));
                transaction.put(Table::ApiKeys, &key_id, &record)
            })
            .await
            .expect("expire key");

        let error = match authenticate_client(&state, &headers("exo_test")).await {
            Ok(_) => panic!("expired key must be rejected"),
            Err(error) => error,
        };
        assert_eq!(error.status(), StatusCode::UNAUTHORIZED);
        assert!(body_text(*error).await.contains("API key expired"));
    }

    #[tokio::test]
    async fn budget_cap_is_enforced_from_key_scoped_spend() {
        let database = TestDatabase::open().await;
        let state = AppState::new(database.config(), database.db.clone());
        seed_api_key(&database.db, "key-a", "Key A", "exo_test")
            .await
            .expect("seed key");
        let key_id = "key-a".to_owned();
        state
            .db
            .write(move |transaction| {
                let mut record = transaction
                    .get::<Record>(Table::ApiKeys, &key_id)?
                    .expect("key exists");
                record.insert("max_cost_micro_usd", Field::I64(1));
                transaction.put(Table::ApiKeys, &key_id, &record)
            })
            .await
            .expect("set cap");
        state.enqueue_request_log(RequestLogRecord {
            id: "log-cost".to_owned(),
            request_id: "log-cost".to_owned(),
            route_alias: "coding".to_owned(),
            provider_id: Some("provider".to_owned()),
            provider_credential_id: None,
            api_key_id: Some("key-a".to_owned()),
            model: "model-a".to_owned(),
            client_protocol: "chat_completions".to_owned(),
            upstream_protocol: None,
            proxy_id: None,
            status: 200,
            duration_ms: 12,
            input_tokens: Some(10),
            output_tokens: Some(5),
            cached_tokens: None,
            cache_input_tokens: None,
            reasoning_effort: None,
            cost_micro_usd: Some(250),
            error: None,
        });
        state.telemetry.flush().await.expect("flush telemetry");

        let error = match authenticate_client(&state, &headers("exo_test")).await {
            Ok(_) => panic!("budget-capped key must be rejected"),
            Err(error) => error,
        };
        assert_eq!(error.status(), StatusCode::FORBIDDEN);
        assert!(body_text(*error).await.contains("API key budget exceeded"));
    }
}
