//! Sign-ins that arrive without an OAuth state (the Cline embedded callback).
//! Such a callback can be replayed or planted by anyone who can reach the
//! listener, so its account is held until an operator confirms it on the
//! dashboard. Nothing is stored before that.

use super::PROVIDER_AUTH_FLOW_TTL;
use crate::admin::errors::{ApiResult, fail};
use crate::provider_adapters::AdapterOAuthAccount;
use crate::state::clock::shared_now_instant;
use crate::state::{GatewayGates, PendingProviderAuthFlow, ProviderAuthFlowStatus};
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

/// Stores the account of a sign-in that carried an OAuth state right away. A
/// sign-in without a state keeps the account in memory until it is confirmed.
pub(crate) async fn deliver_exchanged_account(
    state: &crate::state::AdminRuntime,
    gates: &GatewayGates,
    flow_id: &str,
    flow: &PendingProviderAuthFlow,
    account: AdapterOAuthAccount,
    requires_confirmation: bool,
) {
    if !requires_confirmation {
        super::callback::finish_provider_auth_flow(
            state,
            gates,
            flow_id,
            &flow.adapter_id,
            &flow.provider_id,
            account,
        )
        .await;
        return;
    }
    let mut flows = state.provider_auth_flows.lock().await;
    if let Some(current) = flows.get_mut(flow_id)
        && matches!(
            current.status,
            ProviderAuthFlowStatus::Pending | ProviderAuthFlowStatus::Processing
        )
    {
        current.status = ProviderAuthFlowStatus::AwaitingConfirmation;
        current.held_account = Some(Arc::new(account));
        current.expires_at = shared_now_instant() + PROVIDER_AUTH_FLOW_TTL;
    }
}

/// Stores (`accept`) or discards the held account of one flow, once. Returns
/// the flow's final status.
pub(crate) async fn confirm_held_account(
    state: &crate::state::AdminRuntime,
    gates: &GatewayGates,
    provider_id: &str,
    flow_id: &str,
    accept: bool,
) -> Result<&'static str, (StatusCode, Json<Value>)> {
    let (adapter_id, held) = {
        let mut flows = state.provider_auth_flows.lock().await;
        let Some(flow) = flows
            .get_mut(flow_id)
            .filter(|flow| flow.provider_id == provider_id)
        else {
            return Err(fail(
                StatusCode::NOT_FOUND,
                "sign-in expired; start sign-in again",
            ));
        };
        if flow.status != ProviderAuthFlowStatus::AwaitingConfirmation {
            return Err(fail(
                StatusCode::CONFLICT,
                "no account is waiting for confirmation",
            ));
        }
        let Some(held) = flow.held_account.take() else {
            return Err(fail(
                StatusCode::CONFLICT,
                "no account is waiting for confirmation",
            ));
        };
        flow.status = ProviderAuthFlowStatus::Processing;
        (flow.adapter_id.clone(), held)
    };

    if !accept {
        let mut flows = state.provider_auth_flows.lock().await;
        if let Some(flow) = flows.get_mut(flow_id) {
            flow.status = ProviderAuthFlowStatus::Failed;
            flow.message = Some("The account was not connected.".to_owned());
            flow.expires_at = shared_now_instant() + PROVIDER_AUTH_FLOW_TTL;
        }
        return Ok("failed");
    }

    let account = Arc::try_unwrap(held).unwrap_or_else(|shared| (*shared).clone());
    super::callback::finish_provider_auth_flow(
        state,
        gates,
        flow_id,
        &adapter_id,
        provider_id,
        account,
    )
    .await;
    let flows = state.provider_auth_flows.lock().await;
    Ok(match flows.get(flow_id).map(|flow| flow.status) {
        Some(ProviderAuthFlowStatus::Connected) => "connected",
        _ => "failed",
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ConfirmAccountRequest {
    accept: bool,
}

/// `POST /api/v1/admin/providers/{id}/auth/{flow_id}/confirm`: the operator's
/// decision on the account a state-less sign-in produced.
pub(crate) async fn confirm_provider_auth_account(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<GatewayGates>,
    Path((provider_id, flow_id)): Path<(String, String)>,
    Json(request): Json<ConfirmAccountRequest>,
) -> ApiResult {
    let status =
        confirm_held_account(&state, &gates, &provider_id, &flow_id, request.accept).await?;
    Ok(Json(json!({ "status": status })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infra::storage::{Database, Record, Table};
    use crate::provider_adapters::CLINE_ADAPTER_ID;
    use crate::state::{AppState, ProviderAuthFlowMethod};
    use crate::support::test_support::{ProviderSeed, TestDatabase, seed_provider};
    use axum::http::StatusCode;
    use serde_json::json;
    use std::time::{Duration, Instant};

    const PROVIDER_ID: &str = "cline-provider";
    const FLOW_ID: &str = "flow-1";

    async fn fixture() -> (TestDatabase, AppState) {
        let database = TestDatabase::open().await;
        seed_provider(
            &database.db,
            ProviderSeed {
                id: PROVIDER_ID,
                name: "Cline",
                base_url: "https://api.cline.bot/v1",
                adapter_id: CLINE_ADAPTER_ID,
                auth_type: "oauth",
                model_prefix: "cline-test",
                preferred_protocol: "chat_completions",
                supported_protocols: &["chat_completions"],
            },
        )
        .await
        .expect("seed cline provider");
        let mut config = database.config();
        config.master_key = Some([7_u8; 32]);
        let state = AppState::new(config, database.db.clone());
        (database, state)
    }

    fn pending_flow(now: Instant) -> PendingProviderAuthFlow {
        PendingProviderAuthFlow {
            adapter_id: CLINE_ADAPTER_ID.to_owned(),
            provider_id: PROVIDER_ID.to_owned(),
            method: ProviderAuthFlowMethod::AuthorizationCode {
                oauth_state: "cline-state".to_owned(),
                verifier: "pkce-verifier".to_owned(),
                redirect_uri: "http://127.0.0.1/callback".to_owned(),
            },
            expires_at: now + Duration::from_secs(60),
            status: ProviderAuthFlowStatus::Pending,
            message: None,
            held_account: None,
        }
    }

    fn account(name: &str) -> AdapterOAuthAccount {
        AdapterOAuthAccount {
            payload: json!({
                "accessToken": "access-token",
                "refreshToken": "refresh-token",
                "expiresIn": 3600
            }),
            display_name: name.to_owned(),
        }
    }

    async fn stored_oauth_accounts(db: &Database) -> usize {
        db.read(|transaction| {
            let rows: Vec<(String, Record)> =
                transaction.scan_prefix(Table::ProviderApiKeys, "", 1_000)?;
            Ok(rows
                .iter()
                .filter(|(_, record)| {
                    record.text("provider_id").ok() == Some(PROVIDER_ID)
                        && record.text("credential_type").ok() == Some("oauth")
                })
                .count())
        })
        .await
        .expect("count oauth accounts")
    }

    #[tokio::test]
    async fn a_callback_without_state_stores_nothing_until_confirmed() {
        let (database, state) = fixture().await;
        let flow = pending_flow(Instant::now());
        state
            .admin
            .provider_auth_flows
            .lock()
            .await
            .insert(FLOW_ID.to_owned(), flow.clone());

        deliver_exchanged_account(
            &state.admin,
            &state.gates,
            FLOW_ID,
            &flow,
            account("planted@example.test"),
            true,
        )
        .await;

        assert_eq!(
            stored_oauth_accounts(&database.db).await,
            0,
            "an unconfirmed sign-in must not create a credential"
        );
    }

    #[tokio::test]
    async fn a_callback_with_state_is_stored_as_before() {
        let (database, state) = fixture().await;
        let flow = pending_flow(Instant::now());
        state
            .admin
            .provider_auth_flows
            .lock()
            .await
            .insert(FLOW_ID.to_owned(), flow.clone());

        deliver_exchanged_account(
            &state.admin,
            &state.gates,
            FLOW_ID,
            &flow,
            account("operator@example.test"),
            false,
        )
        .await;

        let message = state
            .admin
            .provider_auth_flows
            .lock()
            .await
            .get(FLOW_ID)
            .and_then(|f| f.message.clone());
        assert_eq!(stored_oauth_accounts(&database.db).await, 1, "{message:?}");
    }

    async fn hold_planted_account(state: &AppState) {
        let flow = pending_flow(Instant::now());
        state
            .admin
            .provider_auth_flows
            .lock()
            .await
            .insert(FLOW_ID.to_owned(), flow.clone());
        deliver_exchanged_account(
            &state.admin,
            &state.gates,
            FLOW_ID,
            &flow,
            account("planted@example.test"),
            true,
        )
        .await;
    }

    async fn held_status(state: &AppState) -> Option<ProviderAuthFlowStatus> {
        state
            .admin
            .provider_auth_flows
            .lock()
            .await
            .get(FLOW_ID)
            .map(|flow| flow.status)
    }

    #[tokio::test]
    async fn a_held_account_is_stored_once_when_the_operator_accepts_it() {
        let (database, state) = fixture().await;
        hold_planted_account(&state).await;
        assert_eq!(
            held_status(&state).await,
            Some(ProviderAuthFlowStatus::AwaitingConfirmation)
        );

        let status = confirm_held_account(&state.admin, &state.gates, PROVIDER_ID, FLOW_ID, true)
            .await
            .expect("confirm");
        assert_eq!(status, "connected");
        assert_eq!(stored_oauth_accounts(&database.db).await, 1);

        let (code, _) =
            confirm_held_account(&state.admin, &state.gates, PROVIDER_ID, FLOW_ID, true)
                .await
                .expect_err("a second confirmation is refused");
        assert_eq!(code, StatusCode::CONFLICT);
        assert_eq!(stored_oauth_accounts(&database.db).await, 1);
    }

    #[tokio::test]
    async fn a_held_account_is_discarded_when_the_operator_rejects_it() {
        let (database, state) = fixture().await;
        hold_planted_account(&state).await;

        let status = confirm_held_account(&state.admin, &state.gates, PROVIDER_ID, FLOW_ID, false)
            .await
            .expect("reject");
        assert_eq!(status, "failed");
        assert_eq!(stored_oauth_accounts(&database.db).await, 0);
        assert_eq!(
            held_status(&state).await,
            Some(ProviderAuthFlowStatus::Failed)
        );
    }

    #[tokio::test]
    async fn confirmation_for_another_provider_changes_nothing() {
        let (database, state) = fixture().await;
        hold_planted_account(&state).await;

        let (code, _) =
            confirm_held_account(&state.admin, &state.gates, "other-provider", FLOW_ID, true)
                .await
                .expect_err("wrong provider is refused");
        assert_eq!(code, StatusCode::NOT_FOUND);
        assert_eq!(stored_oauth_accounts(&database.db).await, 0);
        assert_eq!(
            held_status(&state).await,
            Some(ProviderAuthFlowStatus::AwaitingConfirmation)
        );
    }

    #[tokio::test]
    async fn the_status_names_the_held_account_for_the_operator() {
        let (_database, state) = fixture().await;
        hold_planted_account(&state).await;

        let axum::Json(body) = super::super::provider_auth_status(
            axum::extract::State(state.admin.clone()),
            axum::extract::Path((PROVIDER_ID.to_owned(), FLOW_ID.to_owned())),
        )
        .await
        .expect("status");
        assert_eq!(body["status"], "awaiting_confirmation");
        assert_eq!(body["account_name"], "planted@example.test");
    }
}
