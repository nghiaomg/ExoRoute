//! Provider OAuth and preset administration: provider preset listing,
//! OAuth flow start/status endpoints, and provider auth callback listener
//! and flow unit tests.

use super::*;
use crate::support::clock::now_instant;

mod antigravity_cli;
mod callback;
mod confirmation;
mod device;
mod kiro_import;

pub(crate) use confirmation::confirm_provider_auth_account;

pub(crate) use antigravity_cli::import_antigravity_cli_login;
pub(crate) use callback::{
    LEGACY_PROVIDER_AUTH_CALLBACK_URL, complete_provider_auth_callback,
    complete_provider_auth_callback_for_flow, ensure_provider_auth_callback_listener_locked,
    finish_provider_auth_flow, validate_provider_auth_redirect_uri,
};
#[cfg(test)]
pub(crate) use callback::{
    claim_embedded_provider_auth_callback_flow_without_state, claim_provider_auth_callback_flow,
    has_active_provider_auth_flow, localhost_loopback_addresses, parse_provider_auth_callback_url,
};
pub(crate) use device::{provider_auth_poll, start_provider_device_auth};
pub(crate) use kiro_import::import_kiro_login;

pub(crate) const PROVIDER_AUTH_FLOW_TTL: Duration = Duration::from_secs(5 * 60);
pub(crate) const PROVIDER_AUTH_CALLBACK_METHOD: &str = "authorization_code";
pub(crate) const MAX_PROVIDER_AUTH_CALLBACK_URL_BYTES: usize = 16 * 1024;
pub(crate) const MAX_PROVIDER_AUTH_CALLBACK_BODY_BYTES: usize = 20 * 1024;
pub(crate) const PROVIDER_AUTH_LISTENER_IDLE_GRACE: Duration = Duration::from_secs(30);
pub(crate) const PROVIDER_AUTH_LISTENER_POLL_INTERVAL: Duration = Duration::from_millis(250);
pub(crate) const PROVIDER_AUTH_LISTENER_SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ProviderAuthStartRequest {
    #[serde(default)]
    callback_url: Option<String>,
}

pub(crate) async fn list_provider_presets(
    State(state): State<crate::state::AdminRuntime>,
) -> ApiResult {
    Ok(Json(
        json!({"presets":state.provider_presets_snapshot().all()}),
    ))
}

pub(crate) async fn reload_provider_presets(
    State(state): State<crate::state::AdminRuntime>,
) -> ApiResult {
    match state.reload_provider_presets() {
        Ok(summary) => Ok(Json(json!(summary))),
        Err(error) => Err(fail(
            StatusCode::BAD_REQUEST,
            format!("provider catalog was not reloaded: {error}"),
        )),
    }
}

pub(crate) async fn start_provider_auth(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    State(app): State<crate::state::CallbackRuntime>,
    Path(id): Path<String>,
    request: Option<Json<ProviderAuthStartRequest>>,
) -> ApiResult {
    let lookup_id = id.clone();
    let (adapter_id, base_url) = state
        .db
        .read(move |transaction| {
            transaction
                .get::<crate::infra::storage::Record>(
                    crate::infra::storage::Table::Providers,
                    &lookup_id,
                )?
                .map(|provider| {
                    Ok::<_, crate::infra::storage::StorageError>((
                        provider.text("adapter_id")?.to_owned(),
                        provider.text("base_url")?.to_owned(),
                    ))
                })
                .transpose()
        })
        .await
        .map_err(internal)?
        .ok_or_else(|| fail(StatusCode::NOT_FOUND, "provider not found"))?;
    let Some(_adapter) = provider_adapters::adapter(&adapter_id) else {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider adapter is not registered",
        ));
    };
    if !provider_adapters::capabilities(&adapter_id)
        .is_some_and(|capabilities| capabilities.oauth_accounts)
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "this provider adapter does not support OAuth sign-in",
        ));
    }
    if state.config.master_key.is_none() {
        return Err(fail(
            StatusCode::SERVICE_UNAVAILABLE,
            "set EXOROUTE_MASTER_KEY before connecting a provider account",
        ));
    }

    let requested_callback_url = request.and_then(|request| request.0.callback_url);
    let adapter = provider_adapters::adapter(&adapter_id);
    if adapter.is_some_and(|adapter| adapter.uses_device_authorization()) {
        // A device sign-in has no redirect URI, so a caller-supplied callback
        // URL is a client error rather than something to ignore.
        if requested_callback_url.is_some() {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "this provider signs in with a device code and does not accept a callback URL",
            ));
        }
        return start_provider_device_auth(state, gates, id, adapter_id, base_url).await;
    }
    let redirect_uri = if let Some(callback_url) = requested_callback_url {
        let redirect_uri = validate_provider_auth_redirect_uri(&callback_url)
            .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
        if !adapter.is_some_and(|adapter| adapter.supports_custom_oauth_redirect_uri()) {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "provider adapter does not support custom OAuth callback URLs",
            ));
        }
        redirect_uri
    } else {
        LEGACY_PROVIDER_AUTH_CALLBACK_URL.to_owned()
    };

    let mut verifier_bytes = [0u8; 32];
    let mut state_bytes = [0u8; 32];
    OsRng.fill_bytes(&mut verifier_bytes);
    OsRng.fill_bytes(&mut state_bytes);
    let verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);
    let oauth_state = URL_SAFE_NO_PAD.encode(state_bytes);
    let challenge = match adapter {
        Some(adapter) => adapter.pkce_challenge(&verifier),
        None => Err("provider adapter is not registered".to_owned()),
    }
    .map_err(|_| {
        fail(
            StatusCode::INTERNAL_SERVER_ERROR,
            "could not prepare provider OAuth",
        )
    })?;
    let authorization_url = match adapter {
        Some(adapter) => adapter.authorization_url(&oauth_state, &challenge, Some(&redirect_uri)),
        None => Err("provider adapter is not registered".to_owned()),
    }
    .map_err(|error| {
        tracing::warn!(adapter_id = %adapter_id, error = %error, "could not build provider authorization URL");
        fail(StatusCode::BAD_REQUEST, error)
    })?;
    let flow_id = uuid::Uuid::new_v4().to_string();
    // Serialize flow registration with idle listener shutdown. If shutdown
    // wins this lock, this start will create a fresh listener after it exits;
    // if this start wins, shutdown observes the newly registered active flow.
    let _callback_guard = state.provider_auth_callback_lock.lock().await;
    if redirect_uri == LEGACY_PROVIDER_AUTH_CALLBACK_URL {
        ensure_provider_auth_callback_listener_locked(&app).await?;
    }
    let provider_id_for_flow = id.clone();
    state
        .register_provider_auth_flow(
            flow_id.clone(),
            PendingProviderAuthFlow {
                adapter_id,
                provider_id: provider_id_for_flow,
                method: ProviderAuthFlowMethod::AuthorizationCode {
                    oauth_state,
                    verifier,
                    redirect_uri,
                },
                expires_at: now_instant() + PROVIDER_AUTH_FLOW_TTL,
                status: ProviderAuthFlowStatus::Pending,
                message: None,
                held_account: None,
            },
        )
        .await
        .map_err(|message| fail(StatusCode::TOO_MANY_REQUESTS, message))?;
    Ok(Json(json!({
        "flow_id": flow_id,
        "authorization_url": authorization_url,
        "method": PROVIDER_AUTH_CALLBACK_METHOD,
    })))
}

/// Publishes a failure the dashboard can show for a provider sign-in that is
/// still pending, so a failed attempt never leaves the panel spinning.
pub(super) async fn fail_provider_auth_flow(
    state: &crate::state::AdminRuntime,
    flow_id: &str,
    message: &str,
) {
    if let Some(flow) = state.provider_auth_flows.lock().await.get_mut(flow_id)
        && matches!(
            flow.status,
            ProviderAuthFlowStatus::Pending | ProviderAuthFlowStatus::Processing
        )
    {
        flow.status = ProviderAuthFlowStatus::Failed;
        flow.message = Some(message.to_owned());
        flow.expires_at = now_instant() + PROVIDER_AUTH_FLOW_TTL;
    }
}

/// Records a progress note on a pending sign-in without changing its status.
/// An empty message clears a previous note.
pub(super) async fn note_provider_auth_flow(
    state: &crate::state::AdminRuntime,
    flow_id: &str,
    message: &str,
) {
    if let Some(flow) = state.provider_auth_flows.lock().await.get_mut(flow_id)
        && matches!(
            flow.status,
            ProviderAuthFlowStatus::Pending | ProviderAuthFlowStatus::Processing
        )
    {
        flow.message = (!message.is_empty()).then(|| message.to_owned());
    }
}

pub(crate) async fn provider_auth_status(
    State(state): State<crate::state::AdminRuntime>,
    Path((provider_id, flow_id)): Path<(String, String)>,
) -> ApiResult {
    let flow = state
        .provider_auth_flows
        .lock()
        .await
        .get(&flow_id)
        .cloned();
    let Some(flow) = flow.filter(|flow| flow.provider_id == provider_id) else {
        return Ok(Json(json!({"status":"expired"})));
    };
    if flow.expires_at <= now_instant() && matches!(flow.status, ProviderAuthFlowStatus::Pending) {
        return Ok(Json(json!({"status":"expired"})));
    }
    let status = match flow.status {
        ProviderAuthFlowStatus::Pending | ProviderAuthFlowStatus::Processing => "pending",
        ProviderAuthFlowStatus::AwaitingConfirmation => "awaiting_confirmation",
        ProviderAuthFlowStatus::Connected => "connected",
        ProviderAuthFlowStatus::Failed => "failed",
    };
    // The dashboard has now observed the terminal result, so release the flow
    // entry (including its OAuth state and PKCE verifier) immediately. Clients
    // that never poll are still bounded by PROVIDER_AUTH_TERMINAL_FLOW_TTL.
    if matches!(
        flow.status,
        ProviderAuthFlowStatus::Connected | ProviderAuthFlowStatus::Failed
    ) {
        state.reap_provider_auth_flow_if_terminal(&flow_id).await;
    }
    let (user_code, verification_url) = match &flow.method {
        // A device sign-in is approved in the provider's own page. Re-sending
        // the code lets a reloaded dashboard keep showing it while it polls.
        ProviderAuthFlowMethod::DeviceCode {
            user_code,
            verification_uri,
            ..
        } => (Some(user_code.as_str()), Some(verification_uri.as_str())),
        ProviderAuthFlowMethod::AuthorizationCode { .. } => (None, None),
    };
    // The account name lets the operator check whose account they confirm.
    let account_name = flow
        .held_account
        .as_ref()
        .map(|account| account.display_name.as_str());
    Ok(Json(json!({
        "status": status,
        "message": flow.message,
        "user_code": user_code,
        "verification_url": verification_url,
        "account_name": account_name,
    })))
}
#[cfg(test)]
mod tests;
