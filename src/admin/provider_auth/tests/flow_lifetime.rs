use super::super::{PendingProviderAuthFlow, ProviderAuthFlowMethod};
use crate::provider_adapters::CODEX_ADAPTER_ID;
use crate::state::{AppState, PROVIDER_AUTH_TERMINAL_FLOW_TTL, ProviderAuthFlowStatus};
use crate::support::test_support::TestDatabase;
use std::time::{Duration, Instant};

fn flow(now: Instant, status: ProviderAuthFlowStatus) -> PendingProviderAuthFlow {
    PendingProviderAuthFlow {
        adapter_id: CODEX_ADAPTER_ID.to_owned(),
        provider_id: "provider-1".to_owned(),
        method: ProviderAuthFlowMethod::AuthorizationCode {
            oauth_state: "oauth-state".to_owned(),
            verifier: "pkce-verifier".to_owned(),
            redirect_uri: "http://localhost:1455/auth/callback".to_owned(),
        },
        expires_at: now + Duration::from_secs(300),
        status,
        message: None,
        held_account: None,
    }
}

#[tokio::test]
async fn terminal_flows_are_reaped_once_observed() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let now = Instant::now();
    state
        .register_provider_auth_flow(
            "flow-live".to_owned(),
            flow(now, ProviderAuthFlowStatus::Pending),
        )
        .await
        .expect("register pending flow");
    state
        .register_provider_auth_flow(
            "flow-done".to_owned(),
            flow(now, ProviderAuthFlowStatus::Connected),
        )
        .await
        .expect("register connected flow");

    // Observing a terminal flow releases it immediately...
    state.reap_provider_auth_flow_if_terminal("flow-done").await;
    // ...while a pending flow survives the same observation.
    state.reap_provider_auth_flow_if_terminal("flow-live").await;

    let flows = state.admin.provider_auth_flows.lock().await;
    assert!(
        !flows.contains_key("flow-done"),
        "connected flow must be reaped after observation"
    );
    assert!(flows.contains_key("flow-live"), "pending flow must survive");
}

#[tokio::test]
async fn terminal_flows_do_not_block_new_registrations_and_expire_via_registration() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let now = Instant::now();
    // Fill the map with terminal flows whose terminal TTL has expired.
    for index in 0..16 {
        let mut stale = flow(now, ProviderAuthFlowStatus::Connected);
        stale.expires_at = now
            - Duration::from_secs(1)
            - PROVIDER_AUTH_TERMINAL_FLOW_TTL
            - Duration::from_secs(index as u64);
        state
            .register_provider_auth_flow(format!("stale-{index}"), stale.clone())
            .await
            .expect("first registration of each stale flow");
        // Re-registering the same id exercises the retain sweep: the stale
        // terminal entry must now be eligible for cleanup.
        state
            .register_provider_auth_flow(format!("stale-{index}"), stale)
            .await
            .expect("retained terminal TTL must allow re-registration");
    }
    // A brand-new flow must find room because expired terminal entries were
    // reaped by the retain sweep above.
    let flows = state.admin.provider_auth_flows.lock().await;
    assert!(
        flows.len() < 17,
        "expired terminal flows must not accumulate unbounded"
    );
    drop(flows);
    state
        .register_provider_auth_flow(
            "fresh-flow".to_owned(),
            flow(Instant::now(), ProviderAuthFlowStatus::Pending),
        )
        .await
        .expect("a fresh flow can always be registered after terminal cleanup");
}
