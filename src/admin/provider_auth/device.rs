//! Device-authorization provider sign-in.
//!
//! Providers such as Kilo Code and Meta Muse
//! have no redirect URI: they issue a
//! pending code, the operator approves it in the provider's own page, and the
//! dashboard polls until the account is connected. The start handler registers
//! the flow and the poll handler performs the upstream poll the dashboard
//! requests.

use super::*;
use crate::infra::db::stores::ProviderReadStore;
use crate::state::clock::shared_now_instant;
use std::time::Duration;

/// Starts a device authorization for a provider whose adapter supports it.
///
/// `base_url` is the provider row's own endpoint, so the sign-in reaches the
/// same host the provider routes requests to.
pub(crate) async fn start_provider_device_auth(
    state: crate::state::AdminRuntime,
    gates: crate::state::GatewayGates,
    provider_id: String,
    adapter_id: String,
    base_url: String,
) -> ApiResult {
    let authorization = match provider_adapters::adapter(&adapter_id) {
        Some(adapter) if adapter.uses_device_authorization() => {
            adapter.start_device_authorization(&crate::provider_adapters::AdapterServices::from_slices(&state, &gates), &base_url).await
        }
        Some(_) => Err("provider adapter does not support device authorization".to_owned()),
        None => Err("provider adapter is not registered".to_owned()),
    }
        .map_err(|error| {
            tracing::warn!(adapter_id = %adapter_id, error = %error, "could not start device authorization");
            fail(StatusCode::BAD_GATEWAY, error)
        })?;
    let flow_id = uuid::Uuid::new_v4().to_string();
    let expires_in = authorization.expires_in.min(PROVIDER_AUTH_FLOW_TTL);
    state
        .register_provider_auth_flow(
            flow_id.clone(),
            PendingProviderAuthFlow {
                adapter_id,
                provider_id,
                method: ProviderAuthFlowMethod::DeviceCode {
                    device_code: authorization.device_code.clone(),
                    user_code: authorization.user_code.clone(),
                    verification_uri: authorization.verification_uri.clone(),
                    interval: authorization.interval.as_secs().max(1),
                    last_poll_at: None,
                },
                expires_at: shared_now_instant() + expires_in,
                status: ProviderAuthFlowStatus::Pending,
                message: None,
                held_account: None,
            },
        )
        .await
        .map_err(|message| fail(StatusCode::TOO_MANY_REQUESTS, message))?;
    Ok(Json(json!({
        "flow_id": flow_id,
        "authorization_url": authorization.verification_uri,
        "user_code": authorization.user_code,
        "expires_in": expires_in.as_secs(),
        "interval": authorization.interval.as_secs(),
        "method": "device_code",
    })))
}

/// The provider row's endpoint and display name.
///
/// The endpoint keeps a device poll on the same host the sign-in started
/// against, and the name lets failure messages identify the provider the
/// operator actually selected instead of a hard-coded one.
async fn provider_row_endpoint(
    state: &crate::state::AdminRuntime,
    provider_id: &str,
) -> Result<(String, String), String> {
    let id = provider_id.to_owned();
    state
        .db
        .read(move |tx| {
            let record = tx
                .provider_record(&id)?
                .ok_or(crate::infra::storage::StorageError::NotFound)?;
            Ok((
                record.text("base_url")?.to_owned(),
                record.text("name")?.to_owned(),
            ))
        })
        .await
        .map_err(|_| "the provider was removed while signing in; start sign-in again".to_owned())
}

/// Polls one pending device authorization and reports the flow status.
///
/// The poll is guarded per flow so a repeated dashboard poll cannot reach the
/// provider more often than the cadence the device grant asked for. A transient
/// upstream failure leaves the flow pending with a message the dashboard shows
/// while it keeps polling.
pub(crate) async fn provider_auth_poll(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path((provider_id, flow_id)): Path<(String, String)>,
) -> ApiResult {
    let now = shared_now_instant();
    let prepared = {
        let mut flows = state.provider_auth_flows.lock().await;
        let Some(flow) = flows.get_mut(&flow_id) else {
            return Ok(Json(json!({"status": "expired"})));
        };
        if flow.provider_id != provider_id {
            return Ok(Json(json!({"status": "expired"})));
        }
        if matches!(
            flow.status,
            ProviderAuthFlowStatus::Connected | ProviderAuthFlowStatus::Failed
        ) {
            return Ok(Json(json!({
                "status": match flow.status {
                    ProviderAuthFlowStatus::Connected => "connected",
                    _ => "failed",
                },
                "message": flow.message,
            })));
        }
        if flow.expires_at <= now {
            return Ok(Json(json!({"status": "expired"})));
        }
        let ProviderAuthFlowMethod::DeviceCode {
            device_code,
            interval,
            last_poll_at,
            ..
        } = &mut flow.method
        else {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "this sign-in does not use device authorization",
            ));
        };
        if last_poll_at.is_some_and(|last| {
            now.saturating_duration_since(last) < Duration::from_secs((*interval).max(1))
        }) {
            return Ok(Json(json!({"status": "pending", "message": flow.message})));
        }
        *last_poll_at = Some(now);
        (
            flow.adapter_id.clone(),
            flow.provider_id.clone(),
            device_code.clone(),
        )
    };

    let (adapter_id, flow_provider_id, device_code) = prepared;
    match provider_row_endpoint(&state, &flow_provider_id).await {
        Ok((base_url, provider_name)) => {
            let outcome = match provider_adapters::adapter(&adapter_id) {
                Some(adapter) if adapter.uses_device_authorization() => {
                    adapter
                        .poll_device_authorization(
                            &crate::provider_adapters::AdapterServices::from_slices(&state, &gates),
                            &base_url,
                            &device_code,
                        )
                        .await
                }
                Some(_) => Err("provider adapter does not support device authorization".to_owned()),
                None => Err("provider adapter is not registered".to_owned()),
            };
            match outcome {
                Ok(provider_adapters::AdapterDevicePoll::Approved(account)) => {
                    finish_provider_auth_flow(
                        &state,
                        &gates,
                        &flow_id,
                        &adapter_id,
                        &provider_id,
                        account,
                    )
                    .await;
                }
                Ok(provider_adapters::AdapterDevicePoll::Denied) => {
                    fail_provider_auth_flow(
                        &state,
                        &flow_id,
                        &format!("The {provider_name} request was denied; start sign-in again"),
                    )
                    .await;
                }
                Ok(provider_adapters::AdapterDevicePoll::Expired) => {
                    fail_provider_auth_flow(
                        &state,
                        &flow_id,
                        &format!("The {provider_name} device code expired; start sign-in again"),
                    )
                    .await;
                }
                Ok(provider_adapters::AdapterDevicePoll::SlowDown) => {
                    note_provider_auth_flow(
                        &state,
                        &flow_id,
                        &format!(
                            "{provider_name} is limiting sign-in checks; the next check happens automatically"
                        ),
                    )
                    .await;
                }
                Ok(provider_adapters::AdapterDevicePoll::Pending) => {
                    note_provider_auth_flow(&state, &flow_id, "").await;
                }
                Err(message) => {
                    // A transient upstream failure must not fail a sign-in the
                    // operator may still approve; the dashboard keeps polling
                    // until the flow expires.
                    note_provider_auth_flow(&state, &flow_id, &message).await;
                }
            }
        }
        Err(message) => {
            // A provider removed during sign-in can never complete, so the flow
            // fails instead of polling a row that no longer exists.
            fail_provider_auth_flow(&state, &flow_id, &message).await;
        }
    }

    let flows = state.provider_auth_flows.lock().await;
    let Some(flow) = flows.get(&flow_id) else {
        return Ok(Json(json!({"status": "expired"})));
    };
    let status = match flow.status {
        ProviderAuthFlowStatus::Pending
        | ProviderAuthFlowStatus::Processing
        | ProviderAuthFlowStatus::AwaitingConfirmation => "pending",
        ProviderAuthFlowStatus::Connected => "connected",
        ProviderAuthFlowStatus::Failed => "failed",
    };
    Ok(Json(json!({"status": status, "message": flow.message})))
}
