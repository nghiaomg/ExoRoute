use super::*;
use crate::{
    infra::db::api_keys::{api_key_is_expired, api_key_spent_cost_checked},
    infra::db::stores::ApiKeyStore,
    security::api_key_scope::ApiKeyScope,
};
use std::sync::Arc;

/// An authenticated gateway client: the key ID used for attribution and the
/// parsed access scope enforced before any upstream dispatch.
/// A gateway key presented in a request is 1 to 4096 bytes of visible ASCII.
fn is_well_formed_key_token(token: &str) -> bool {
    !token.is_empty() && token.len() <= 4096 && token.bytes().all(|byte| byte.is_ascii_graphic())
}

pub(super) struct AuthenticatedClient {
    pub(super) key_id: String,
    pub(super) scope: Arc<ApiKeyScope>,
    /// The key's own requests-per-minute cap, if it has one.
    pub(super) rpm: Option<u64>,
    /// Whether the key has a spend cap, which admits one request at a time.
    pub(super) budgeted: bool,
    /// Whether the operator is currently capturing this key's requests.
    pub(super) capture: bool,
}

pub(super) async fn authenticate_client(
    state: &crate::state::GatewayRuntime,
    headers: &HeaderMap,
) -> Result<AuthenticatedClient, Box<Response>> {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .or_else(|| headers.get("x-api-key").and_then(|h| h.to_str().ok()))
        .or_else(|| headers.get("x-goog-api-key").and_then(|h| h.to_str().ok()));
    let Some(token) = token else {
        return Err(Box::new(gateway_error(
            StatusCode::UNAUTHORIZED,
            "gateway API key required",
        )));
    };
    // Malformed tokens are refused here, before the database is read.
    if !is_well_formed_key_token(token) {
        return Err(Box::new(gateway_error(
            StatusCode::UNAUTHORIZED,
            "invalid gateway API key",
        )));
    }
    let candidate = token_hash(token);
    let lookup_hash = candidate.to_vec();
    let authenticated = state
        .db()
        .read(move |transaction| {
            let Some((id, record)) = transaction.api_key_by_token_hash(&lookup_hash)? else {
                return Ok(None);
            };
            if !record.boolean("enabled")? || !secure_eq(record.bytes("token_hash")?, &lookup_hash)
            {
                return Ok(None);
            }
            let scope = ApiKeyScope::from_record(&record)?;
            let max_cost = record
                .optional_integer("max_cost_micro_usd")?
                .and_then(|v| u64::try_from(v).ok());
            let rpm = record
                .optional_integer("rpm")?
                .and_then(|v| u64::try_from(v).ok())
                .filter(|v| *v > 0);
            let capture = record
                .optional_integer("capture_until")?
                .is_some_and(|until| until > crate::support::clock::unix_seconds());
            Ok(Some((
                id,
                capture,
                scope,
                max_cost,
                rpm,
                api_key_is_expired(&record),
            )))
        })
        .await
        .map_err(gateway_database_error)?;
    let Some((key_id, capture, scope, max_cost, rpm, expired)) = authenticated else {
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
    if let Some(cap) = max_cost.filter(|cap| *cap > 0) {
        let spent = api_key_spent_cost_checked(state.db(), &state.telemetry, &key_id)
            .await
            .map_err(gateway_database_error)?;
        if spent >= cap {
            return Err(Box::new(gateway_error(
                StatusCode::FORBIDDEN,
                "API key budget exceeded",
            )));
        }
    }
    // `last_used_at` is an administrative hint; throttle writes so it does not
    // turn every accepted gateway request into a serialized database writer.
    if state.gates.api_key_last_used_updates.check(&key_id).allowed {
        let update_id = key_id.clone();
        let timestamp = crate::infra::db::utc_timestamp_now().map_err(gateway_database_error)?;
        if let Err(error) = state
            .db()
            .write(move |transaction| transaction.touch_api_key_last_used(&update_id, &timestamp))
            .await
        {
            tracing::debug!(%error, api_key_id = %key_id, "could not persist API key usage timestamp");
        }
    }
    Ok(AuthenticatedClient {
        key_id,
        scope: Arc::new(scope),
        rpm,
        capture,
        budgeted: max_cost.is_some_and(|cap| cap > 0),
    })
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
            .db()
            .write(move |transaction| {
                let mut record = transaction
                    .get::<Record>(Table::ApiKeys, &key_id)?
                    .expect("key exists");
                record.insert("expires_at", Field::Text("2020-01-01T00:00:00Z".to_owned()));
                transaction.put(Table::ApiKeys, &key_id, &record)
            })
            .await
            .expect("expire key");

        let error = match authenticate_client(
            &<crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state),
            &headers("exo_test"),
        )
        .await
        {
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
            .db()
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
            route_id: None,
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
            first_output_ms: None,
            records_attempt: true,
        });
        state.telemetry().flush().await.expect("flush telemetry");

        let error = match authenticate_client(
            &<crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state),
            &headers("exo_test"),
        )
        .await
        {
            Ok(_) => panic!("budget-capped key must be rejected"),
            Err(error) => error,
        };
        assert_eq!(error.status(), StatusCode::FORBIDDEN);
        assert!(body_text(*error).await.contains("API key budget exceeded"));
    }
}

#[cfg(test)]
mod token_format_tests {
    use super::is_well_formed_key_token;

    #[test]
    fn only_visible_ascii_within_the_length_bound_reaches_the_database() {
        assert!(is_well_formed_key_token(
            "exo_11111111-1111-4111-8111-111111111111"
        ));
        assert!(!is_well_formed_key_token(""));
        assert!(!is_well_formed_key_token("exo with space"));
        assert!(!is_well_formed_key_token("exo\tTab"));
        assert!(!is_well_formed_key_token("é-non-ascii"));
        assert!(!is_well_formed_key_token(&"k".repeat(4097)));
        assert!(is_well_formed_key_token(&"k".repeat(4096)));
    }
}
