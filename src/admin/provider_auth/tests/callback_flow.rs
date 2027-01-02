use super::super::{
    LEGACY_PROVIDER_AUTH_CALLBACK_URL, PendingProviderAuthFlow, ProviderAuthFlowMethod,
    ProviderAuthFlowStatus, claim_embedded_provider_auth_callback_flow_without_state,
    claim_provider_auth_callback_flow,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde_json::json;
use std::{collections::HashMap, sync::Arc, time::Duration};
use tokio::sync::Mutex;

fn pending_flow(now: std::time::Instant) -> PendingProviderAuthFlow {
    PendingProviderAuthFlow {
        adapter_id: crate::provider_adapters::CODEX_ADAPTER_ID.to_owned(),
        provider_id: "provider-1".to_owned(),
        method: ProviderAuthFlowMethod::AuthorizationCode {
            oauth_state: "expected-state".to_owned(),
            verifier: "pkce-verifier".to_owned(),
            redirect_uri: LEGACY_PROVIDER_AUTH_CALLBACK_URL.to_owned(),
        },
        expires_at: now + Duration::from_secs(60),
        status: ProviderAuthFlowStatus::Pending,
        message: None,
        held_account: None,
    }
}

fn pending_cline_flow(now: std::time::Instant) -> PendingProviderAuthFlow {
    PendingProviderAuthFlow {
        adapter_id: crate::provider_adapters::CLINE_ADAPTER_ID.to_owned(),
        provider_id: "cline-provider".to_owned(),
        method: ProviderAuthFlowMethod::AuthorizationCode {
            oauth_state: "cline-state".to_owned(),
            verifier: "pkce-verifier".to_owned(),
            redirect_uri: LEGACY_PROVIDER_AUTH_CALLBACK_URL.to_owned(),
        },
        expires_at: now + Duration::from_secs(60),
        status: ProviderAuthFlowStatus::Pending,
        message: None,
        held_account: None,
    }
}

fn embedded_cline_code() -> String {
    URL_SAFE_NO_PAD.encode(
        serde_json::to_vec(&json!({
            "accessToken": "access-token",
            "refreshToken": "refresh-token",
            "expiresIn": 3600
        }))
        .expect("encode embedded Cline callback"),
    )
}

#[tokio::test]
async fn concurrent_callback_replays_claim_the_flow_only_once() {
    let now = std::time::Instant::now();
    let flows = Arc::new(Mutex::new(HashMap::from([(
        "flow-1".to_owned(),
        pending_flow(now),
    )])));
    let first_flows = Arc::clone(&flows);
    let second_flows = Arc::clone(&flows);
    let first = async move {
        let mut flows = first_flows.lock().await;
        claim_provider_auth_callback_flow(
            &mut flows,
            std::time::Instant::now(),
            "expected-state",
            None,
        )
    };
    let second = async move {
        let mut flows = second_flows.lock().await;
        claim_provider_auth_callback_flow(
            &mut flows,
            std::time::Instant::now(),
            "expected-state",
            None,
        )
    };
    let (first, second) = tokio::join!(first, second);
    let first = first.expect("first callback state is valid");
    let second = second.expect("replayed callback maps to its in-progress flow");

    let newly_claimed_count = usize::from(first.newly_claimed_flow.is_some() as u8)
        + usize::from(second.newly_claimed_flow.is_some() as u8);
    assert_eq!(newly_claimed_count, 1);
    assert_eq!(first.status, "pending");
    assert_eq!(second.status, "pending");
}

#[test]
fn callback_state_must_match_the_selected_provider_flow() {
    let now = std::time::Instant::now();
    let mut flows = HashMap::from([("flow-1".to_owned(), pending_flow(now))]);
    let result = claim_provider_auth_callback_flow(
        &mut flows,
        now,
        "different-state",
        Some(("provider-1", "flow-1")),
    );

    assert!(result.is_err());
    assert_eq!(flows["flow-1"].status, ProviderAuthFlowStatus::Pending);
}

#[test]
fn embedded_cline_callback_without_state_claims_the_only_matching_flow() {
    let now = std::time::Instant::now();
    let mut flows = HashMap::from([("cline-flow".to_owned(), pending_cline_flow(now))]);
    let result = claim_embedded_provider_auth_callback_flow_without_state(
        &mut flows,
        now,
        &embedded_cline_code(),
        None,
    )
    .expect("embedded Cline callback claims its pending flow");

    assert_eq!(result.flow_id, "cline-flow");
    assert_eq!(result.status, "pending");
    assert!(result.newly_claimed_flow.is_some());
    assert_eq!(
        flows["cline-flow"].status,
        ProviderAuthFlowStatus::Processing
    );
}

#[test]
fn embedded_cline_callback_without_state_rejects_non_cline_and_ambiguous_flows() {
    let now = std::time::Instant::now();
    let mut non_cline = HashMap::from([("flow-1".to_owned(), pending_flow(now))]);
    assert!(
        claim_embedded_provider_auth_callback_flow_without_state(
            &mut non_cline,
            now,
            &embedded_cline_code(),
            None,
        )
        .is_err()
    );

    let mut ambiguous = HashMap::from([
        ("cline-flow-1".to_owned(), pending_cline_flow(now)),
        ("cline-flow-2".to_owned(), pending_cline_flow(now)),
    ]);
    let result = claim_embedded_provider_auth_callback_flow_without_state(
        &mut ambiguous,
        now,
        &embedded_cline_code(),
        None,
    );
    assert!(result.is_err());
    assert!(
        ambiguous
            .values()
            .all(|flow| { flow.status == ProviderAuthFlowStatus::Pending })
    );
}
