//! L-12 contract test: one parameterised sweep over all 44 registered
//! adapters. Every adapter must satisfy the same observable contract
//! against its own preset metadata: a usable endpoint for each declared
//! upstream protocol, acceptance of each declared auth type, and a
//! panic-free `prepare_body` for representative request bodies.
//!
//! This suite is the safety net for the I-01 trait split: it runs against
//! the fat `ProviderAdapter` facade and must keep passing unchanged when
//! the capability traits underneath are reshaped.
use super::support::*;
use super::*;
use std::collections::HashSet;

const ALL_UPSTREAM_PROTOCOLS: [UpstreamProtocol; 4] = [
    UpstreamProtocol::ChatCompletions,
    UpstreamProtocol::Responses,
    UpstreamProtocol::Messages,
    UpstreamProtocol::GoogleGenerateContent,
];

/// Adapters whose `upstream_endpoint` currently answers successfully for a
/// protocol their preset does not declare (L-13). The declared-direction
/// assertion below is strict for every adapter; the undeclared direction is
/// asserted only outside this list. Shrink this list as adapters are
/// tightened, never grow it silently.
const UNDECLARED_PROTOCOL_TOLERATED: &[&str] = &[
    // CompatAdapter (shared by these eleven) builds any OpenAI suffix.
    "moonshot",
    "zhipu",
    "minimax",
    "sambanova",
    "hyperbolic",
    "deepinfra",
    "novita",
    "github_models",
    "ollama",
    "lm_studio",
    "vllm",
    // Codex pins its endpoint to /responses and ignores the protocol argument.
    CODEX_ADAPTER_ID,
];

/// Base URL input that is valid for `adapter_id`'s endpoint contract: the
/// preset default, plus the two adapters whose deployment-shaped endpoints
/// cannot be built from an empty or example base URL.
fn contract_base_url(adapter_id: &str) -> &'static str {
    match adapter_id {
        AZURE_ADAPTER_ID => "https://example.com/v1?api-version=2024-02-01",
        VERTEX_ADAPTER_ID => {
            "https://us-central1-aiplatform.googleapis.com/v1/projects/demo-project"
        }
        _ => preset_for_adapter(adapter_id)
            .and_then(|preset| preset.default_base_url)
            .unwrap_or("https://example.com/v1"),
    }
}

fn contract_model(adapter_id: &str) -> &'static str {
    match adapter_id {
        AZURE_ADAPTER_ID => "gpt-4o",
        VERTEX_ADAPTER_ID => "gemini-2.5-flash",
        // ClinePass only routes models in its subscription namespace.
        CLINEPASS_ADAPTER_ID => "cline-pass/test-model",
        _ => "test-model",
    }
}

#[test]
fn registry_contains_exactly_44_adapters_with_unique_ids() {
    let adapters = registry::adapters();
    assert_eq!(adapters.len(), 44, "ADAPTERS must register 44 adapters");
    let mut ids = HashSet::new();
    for registered in adapters {
        let id = registered.adapter_id();
        assert!(ids.insert(id), "duplicate adapter id {id}");
        assert!(
            std::ptr::eq(
                adapter(registered.adapter_id()).expect("adapter must round-trip through lookup"),
                *registered
            ),
            "lookup must return the registered adapter {id}"
        );
    }
    assert!(adapter("definitely-not-registered").is_none());
}

#[test]
fn catalog_tables_cover_exactly_the_registered_adapters() {
    let adapter_ids: HashSet<&str> = registry::adapters()
        .iter()
        .map(|adapter| adapter.adapter_id())
        .collect();
    let descriptor_ids: HashSet<&str> = registry::provider_descriptors()
        .iter()
        .map(|descriptor| descriptor.id)
        .collect();
    assert_eq!(
        adapter_ids, descriptor_ids,
        "PROVIDER_DESCRIPTORS must cover exactly the registered adapters (O-09)"
    );
    for preset in presets::all_presets() {
        assert!(
            adapter_ids.contains(preset.adapter_id),
            "preset {} targets unregistered adapter {}",
            preset.id,
            preset.adapter_id
        );
    }
    for adapter in registry::adapters() {
        let adapter_id = adapter.adapter_id();
        let caps = capabilities(adapter_id)
            .unwrap_or_else(|| panic!("adapter {adapter_id} has no preset capabilities"));
        let descriptor = registry::provider_descriptor(adapter_id)
            .unwrap_or_else(|| panic!("adapter {adapter_id} has no descriptor"));
        // One capability source of truth (O-06): descriptor flags are derived
        // from the preset capabilities and adapter behaviour, never declared
        // independently.
        assert_eq!(
            descriptor.capabilities.local_transport,
            adapter.local_transport().is_some(),
            "{adapter_id} local_transport flag must match trait behaviour"
        );
        assert_eq!(
            descriptor.capabilities.catalog_authoritative, caps.model_catalog_authoritative,
            "{adapter_id} catalog_authoritative must come from preset capabilities"
        );
        assert_eq!(
            descriptor.capabilities.quota_aware, caps.local_quota_tracking,
            "{adapter_id} quota_aware must come from local_quota_tracking"
        );
        assert_eq!(
            descriptor.capabilities.event_stream_response,
            adapter.wants_event_stream(),
            "{adapter_id} descriptor event_stream_response must match trait behaviour (L-06)"
        );
    }
}

#[test]
fn every_adapter_builds_endpoints_for_its_declared_protocols() {
    for adapter in registry::adapters() {
        let adapter_id = adapter.adapter_id();
        let caps = capabilities(adapter_id).expect("preset capabilities");
        let base_url = contract_base_url(adapter_id);
        let model = contract_model(adapter_id);
        for protocol in ALL_UPSTREAM_PROTOCOLS {
            let declared = caps
                .supported_upstream_protocols
                .contains(&protocol.as_str());
            let result = adapter.upstream_endpoint(base_url, protocol, model, false, None);
            if declared {
                assert!(
                    result.is_ok(),
                    "{adapter_id} declares {} but upstream_endpoint failed: {:?}",
                    protocol.as_str(),
                    result.err()
                );
            } else if !UNDECLARED_PROTOCOL_TOLERATED.contains(&adapter_id) {
                assert!(
                    result.is_err(),
                    "{adapter_id} must reject undeclared protocol {}",
                    protocol.as_str()
                );
            }
        }
    }
}

#[test]
fn every_adapter_accepts_each_auth_type_its_preset_declares() {
    for adapter in registry::adapters() {
        let adapter_id = adapter.adapter_id();
        let preset = preset_for_adapter(adapter_id).expect("registered preset");
        let base_url = contract_base_url(adapter_id);
        let supported: Vec<String> = preset
            .default_supported_protocols
            .iter()
            .map(|protocol| (*protocol).to_owned())
            .collect();
        for auth_type in preset.supported_auth_types {
            // Adapters disagree on whether a no-key auth type tolerates a
            // stored key, so acceptance under either key state is the
            // contract: the declared auth type must be configurable.
            let accepted = [false, true].iter().any(|api_keys_present| {
                adapter
                    .validate_config(
                        preset,
                        auth_type,
                        base_url,
                        preset.default_preferred_protocol,
                        &supported,
                        *api_keys_present,
                    )
                    .is_ok()
            });
            assert!(
                accepted,
                "{adapter_id} preset declares auth type {auth_type} but validate_config rejects it"
            );
        }
        for api_keys_present in [false, true] {
            assert!(
                adapter
                    .validate_config(
                        preset,
                        "__unsupported_auth_type__",
                        base_url,
                        preset.default_preferred_protocol,
                        &supported,
                        api_keys_present,
                    )
                    .is_err(),
                "{adapter_id} must reject an auth type its preset does not declare"
            );
        }
    }
}

#[test]
fn every_adapter_prepare_body_never_panics() {
    let bodies = [
        json!({}),
        json!({
            "model": "test-model",
            "messages": [{"role": "user", "content": "hello"}],
            "stream": false
        }),
        json!({
            "model": "test-model",
            "input": null,
            "prompt_cache_key": "",
            "reasoning": {"effort": "high"},
            "max_tokens": 16,
            "temperature": 0.5
        }),
        json!({"reasoning_effort": "minimal", "tools": [{"type": "function"}]}),
    ];
    for adapter in registry::adapters() {
        for body in &bodies {
            let mut prepared = body.clone();
            adapter.prepare_body(&mut prepared, "contract-test-request-id");
        }
    }
}

#[test]
fn local_transport_is_declared_only_by_the_three_local_adapters() {
    let mut locals: Vec<&str> = registry::adapters()
        .iter()
        .filter(|adapter| adapter.local_transport().is_some())
        .map(|adapter| adapter.adapter_id())
        .collect();
    locals.sort_unstable();
    assert_eq!(
        locals,
        [
            DEVIN_CLI_ADAPTER_ID,
            DEVIN_DESKTOP_ADAPTER_ID,
            KIRO_ADAPTER_ID
        ]
    );
    for adapter_id in [
        DEVIN_CLI_ADAPTER_ID,
        DEVIN_DESKTOP_ADAPTER_ID,
        KIRO_ADAPTER_ID,
    ] {
        assert!(uses_local_transport(adapter_id), "{adapter_id}");
    }
    assert!(!uses_local_transport(OPENAI_ADAPTER_ID));
}
