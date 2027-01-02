use super::super::{
    LEGACY_PROVIDER_AUTH_CALLBACK_URL, PendingProviderAuthFlow, ProviderAuthFlowMethod,
    ProviderAuthFlowStatus, has_active_provider_auth_flow, localhost_loopback_addresses,
};
use std::net::SocketAddr;
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

#[test]
fn a_pending_device_sign_in_does_not_keep_the_callback_listener_alive() {
    let now = Instant::now();
    let mut flows = HashMap::from([(
        "flow-device".to_owned(),
        PendingProviderAuthFlow {
            adapter_id: crate::provider_adapters::KILOCODE_ADAPTER_ID.to_owned(),
            provider_id: "kilocode".to_owned(),
            method: ProviderAuthFlowMethod::DeviceCode {
                device_code: "device-code".to_owned(),
                user_code: "device-code".to_owned(),
                verification_uri: "https://api.kilo.ai/device".to_owned(),
                interval: 3,
                last_poll_at: None,
            },
            expires_at: now + Duration::from_secs(300),
            status: ProviderAuthFlowStatus::Pending,
            message: None,
            held_account: None,
        },
    )]);
    assert!(
        !has_active_provider_auth_flow(&flows, now),
        "a device sign-in must not hold the loopback callback port"
    );

    // The same flow shape using a redirect does hold it.
    flows.insert(
        "flow-redirect".to_owned(),
        PendingProviderAuthFlow {
            adapter_id: crate::provider_adapters::KILOCODE_ADAPTER_ID.to_owned(),
            provider_id: "kilocode".to_owned(),
            method: ProviderAuthFlowMethod::AuthorizationCode {
                oauth_state: "state".to_owned(),
                verifier: "verifier".to_owned(),
                redirect_uri: LEGACY_PROVIDER_AUTH_CALLBACK_URL.to_owned(),
            },
            expires_at: now + Duration::from_secs(300),
            status: ProviderAuthFlowStatus::Pending,
            message: None,
            held_account: None,
        },
    );
    assert!(has_active_provider_auth_flow(&flows, now));
}

#[test]
fn localhost_callback_binds_each_resolved_loopback_family_only() {
    let ipv4 = SocketAddr::from(([127, 0, 0, 1], 1455));
    let ipv6 = SocketAddr::from(([0, 0, 0, 0, 0, 0, 0, 1], 1455));
    let non_loopback = SocketAddr::from(([192, 0, 2, 1], 1455));
    let addresses = localhost_loopback_addresses([ipv4, ipv6, ipv4, non_loopback]);

    assert_eq!(addresses, vec![ipv4, ipv6]);
    assert!(addresses.iter().all(|address| address.ip().is_loopback()));
}

#[test]
fn a_new_pending_flow_extends_the_listener_idle_window() {
    let now = Instant::now();
    let mut flows = HashMap::new();
    assert!(!has_active_provider_auth_flow(&flows, now));

    flows.insert(
        "flow-1".to_owned(),
        PendingProviderAuthFlow {
            adapter_id: crate::provider_adapters::CODEX_ADAPTER_ID.to_owned(),
            provider_id: "codex".to_owned(),
            method: ProviderAuthFlowMethod::AuthorizationCode {
                oauth_state: "state".to_owned(),
                verifier: "verifier".to_owned(),
                redirect_uri: LEGACY_PROVIDER_AUTH_CALLBACK_URL.to_owned(),
            },
            expires_at: now + Duration::from_secs(60),
            status: ProviderAuthFlowStatus::Pending,
            message: None,
            held_account: None,
        },
    );
    assert!(has_active_provider_auth_flow(&flows, now));

    flows.get_mut("flow-1").unwrap().status = ProviderAuthFlowStatus::Processing;
    assert!(has_active_provider_auth_flow(&flows, now));

    flows.get_mut("flow-1").unwrap().status = ProviderAuthFlowStatus::Connected;
    assert!(!has_active_provider_auth_flow(&flows, now));

    flows.get_mut("flow-1").unwrap().status = ProviderAuthFlowStatus::Pending;
    assert!(!has_active_provider_auth_flow(
        &flows,
        now + Duration::from_secs(61)
    ));
}
