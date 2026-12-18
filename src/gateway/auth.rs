use super::*;
use crate::{
    infra::db::api_keys::{api_key_is_expired, api_key_lifetime_spent},
    infra::db::stores::ApiKeyStore,
    security::api_key_scope::ApiKeyScope,
};
use std::sync::Arc;

/// An authenticated gateway client: the key ID used for attribution and the
/// parsed access scope enforced before any upstream dispatch. For a capped
/// key the client also carries the budget admission guard: the per-key
/// lock is held from the spend check below until the request (and its
/// telemetry cost commit) finishes, which is what makes the cap a hard
/// bound instead of a race between parallel requests.
pub(super) struct AuthenticatedClient {
    pub(super) key_id: String,
    pub(super) scope: Arc<ApiKeyScope>,
    pub(super) budget_guard: Option<Arc<crate::gateway::ApiKeyBudgetGuard>>,
}

pub(super) async fn authenticate_client(
    state: &crate::state::GatewayRuntime,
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
            Ok(Some((
                id,
                scope,
                max_cost,
                api_key_is_expired(&record),
                api_key_lifetime_spent(&record),
            )))
        })
        .await
        .map_err(gateway_database_error)?;
    let Some((key_id, scope, max_cost, expired, lifetime_spent)) = authenticated else {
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
    // Hard budget gate. Only capped keys take the per-key lock; uncapped
    // keys keep today's lock-free admission. Under the lock the committed
    // lifetime counter is re-read, so a request that queued behind a
    // predecessor sees that predecessor's committed cost. An absent or
    // unreconciled counter means the total cannot be trusted: fail closed.
    let budget_guard = if let Some(cap) = max_cost.filter(|cap| *cap > 0) {
        let guard = crate::gateway::ApiKeyBudgetGuard::acquire(
            &state.gates.api_key_budget_locks,
            &key_id,
            state.telemetry().clone(),
        )
        .await;
        let committed = state
            .db()
            .read({
                let key_id = key_id.clone();
                move |transaction| {
                    Ok(transaction
                        .api_key_record(&key_id)?
                        .and_then(|record| api_key_lifetime_spent(&record)))
                }
            })
            .await
            .map_err(gateway_database_error)?;
        let _ = lifetime_spent;
        match committed {
            None => {
                return Err(Box::new(gateway_error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "API key budget state is unavailable",
                )));
            }
            Some(spent) if spent >= cap => {
                return Err(Box::new(gateway_error(
                    StatusCode::FORBIDDEN,
                    "API key budget exceeded",
                )));
            }
            Some(_) => Some(Arc::new(guard)),
        }
    } else {
        None
    };
    // `last_used_at` is an administrative hint; throttle writes so it does not
    // turn every accepted gateway request into a serialized LMDB writer.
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
        budget_guard,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infra::storage::{Field, Record, Table};
    use crate::state::AppState;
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
                record.insert("spent_cost_lifetime_micro_usd", Field::I64(0));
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

    fn log_with_cost(id: &str, cost: i64) -> RequestLogRecord {
        RequestLogRecord {
            id: id.to_owned(),
            request_id: id.to_owned(),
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
            cost_micro_usd: Some(cost),
            error: None,
        }
    }

    #[tokio::test]
    async fn parallel_requests_cannot_race_past_the_budget_cap() {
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
                record.insert("max_cost_micro_usd", Field::I64(100));
                transaction.put(Table::ApiKeys, &key_id, &record)
            })
            .await
            .expect("set cap");
        let runtime =
            <crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state);
        // Eight admissions race. TestDatabase seed already stamps the
        // reconciled counter at 0, and each successful admission holder
        // commits 60 micro-USD before releasing the guard, so exactly one
        // of the eight may pass: the second reader must observe 60 and the
        // rest must observe >= 100 and be rejected.
        let mut handles = Vec::new();
        for index in 0..8 {
            let runtime = runtime.clone();
            let telemetry = state.telemetry().clone();
            handles.push(tokio::spawn(async move {
                match authenticate_client(&runtime, &headers("exo_test")).await {
                    Ok(client) => {
                        telemetry.enqueue_request_log(log_with_cost(&format!("log-{index}"), 60));
                        telemetry.flush().await.expect("flush");
                        drop(client.budget_guard);
                        true
                    }
                    Err(_) => false,
                }
            }));
        }
        let mut admitted = 0;
        for handle in handles {
            if handle.await.expect("worker") {
                admitted += 1;
            }
        }
        assert_eq!(admitted, 1, "only the first admission fits under the cap");
        let spent = state
            .db()
            .read(|transaction| {
                let record = transaction
                    .get::<Record>(Table::ApiKeys, "key-a")?
                    .expect("key exists");
                Ok(crate::infra::db::api_keys::api_key_lifetime_spent(&record))
            })
            .await
            .expect("read spent");
        assert_eq!(spent, Some(60));
    }

    #[tokio::test]
    async fn unreconciled_budget_counter_fails_closed() {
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
                record.insert("max_cost_micro_usd", Field::I64(1_000_000));
                record.insert("spent_cost_reconciled", Field::Bool(false));
                transaction.put(Table::ApiKeys, &key_id, &record)
            })
            .await
            .expect("mark unreconciled");
        let error = match authenticate_client(
            &<crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state),
            &headers("exo_test"),
        )
        .await
        {
            Ok(_) => panic!("unreconciled counter must fail closed"),
            Err(error) => error,
        };
        assert_eq!(error.status(), StatusCode::SERVICE_UNAVAILABLE);
    }
}
