//! Registration tables: the 45 adapters and their descriptors.
//!
//! This is the single place a new provider is registered. The descriptor
//! flags are not a second capability table (O-06/O-09):
//! `catalog_authoritative`, `quota_aware` and `event_stream_response` are
//! read back from the preset capabilities, and `local_transport` from the
//! adapter's trait behaviour, so the four tables (ids, adapters,
//! descriptors, presets) cannot drift apart. The contract test in
//! `tests/contract.rs` asserts the four cover exactly the same 45 ids.

#[cfg(test)]
use super::super::ANTHROPIC_ADAPTER_ID;
#[cfg(test)]
use super::super::ANTIGRAVITY_ADAPTER_ID;
#[cfg(test)]
use super::super::CEREBRAS_ADAPTER_ID;
#[cfg(test)]
use super::super::CLINE_ADAPTER_ID;
#[cfg(test)]
use super::super::CLINEPASS_ADAPTER_ID;
#[cfg(test)]
use super::super::CODEX_ADAPTER_ID;
#[cfg(test)]
use super::super::COMMAND_CODE_ADAPTER_ID;
#[cfg(test)]
use super::super::DASHSCOPE_ADAPTER_ID;
#[cfg(test)]
use super::super::DEEPSEEK_ADAPTER_ID;
#[cfg(test)]
use super::super::DEVIN_CLI_ADAPTER_ID;
#[cfg(test)]
use super::super::DEVIN_DESKTOP_ADAPTER_ID;
#[cfg(test)]
use super::super::FIREWORKS_ADAPTER_ID;
#[cfg(test)]
use super::super::FREEBUFF_ADAPTER_ID;
#[cfg(test)]
use super::super::GEMINI_ADAPTER_ID;
#[cfg(test)]
use super::super::GENERIC_ADAPTER_ID;
#[cfg(test)]
use super::super::GROQ_ADAPTER_ID;
use super::super::GatewayAttemptAdapter;
#[cfg(test)]
use super::super::KILO_GATEWAY_ADAPTER_ID;
#[cfg(test)]
use super::super::KILOCODE_ADAPTER_ID;
#[cfg(test)]
use super::super::KIRO_ADAPTER_ID;
#[cfg(test)]
use super::super::MISTRAL_ADAPTER_ID;
#[cfg(test)]
use super::super::MUSE_ADAPTER_ID;
#[cfg(test)]
use super::super::NVIDIA_NIM_ADAPTER_ID;
#[cfg(test)]
use super::super::OPENAI_ADAPTER_ID;
#[cfg(test)]
use super::super::OPENCODE_GO_ADAPTER_ID;
#[cfg(test)]
use super::super::OPENCODE_ZEN_ADAPTER_ID;
#[cfg(test)]
use super::super::OPENROUTER_ADAPTER_ID;
#[cfg(test)]
use super::super::PERPLEXITY_ADAPTER_ID;
use super::super::ProviderAdapter;
#[cfg(test)]
use super::super::QODER_ADAPTER_ID;
#[cfg(test)]
use super::super::QODER_CN_ADAPTER_ID;
#[cfg(test)]
use super::super::SUBQ_ADAPTER_ID;
#[cfg(test)]
use super::super::TOGETHER_ADAPTER_ID;
#[cfg(test)]
use super::super::XAI_ADAPTER_ID;
use super::super::antigravity;
use super::super::azure;
use super::super::cline;
use super::super::cloud_api;
use super::super::command_code;
use super::super::compat;
use super::super::devin_cli;
use super::super::devin_desktop;
use super::super::freebuff;
use super::super::generic;
use super::super::kilo;
use super::super::kilocode;
use super::super::kiro;
use super::super::muse;
use super::super::nvidia_nim;
use super::super::opencode;
use super::super::openrouter;
#[cfg(test)]
use super::super::presets;
use super::super::qoder;
use super::super::vertex;
#[cfg(test)]
use super::super::{
    AZURE_ADAPTER_ID, DEEPINFRA_ADAPTER_ID, GITHUB_MODELS_ADAPTER_ID, HYPERBOLIC_ADAPTER_ID,
    LM_STUDIO_ADAPTER_ID, MINIMAX_ADAPTER_ID, MOONSHOT_ADAPTER_ID, NOVITA_ADAPTER_ID,
    OLLAMA_ADAPTER_ID, SAMBANOVA_ADAPTER_ID, VERTEX_ADAPTER_ID, VLLM_ADAPTER_ID, ZHIPU_ADAPTER_ID,
};
use serde_json::Value;
use std::time::Duration;

static ADAPTERS: [&'static dyn ProviderAdapter; 45] = [
    &generic::GENERIC_ADAPTER,
    &devin_cli::DEVIN_CLI_ADAPTER,
    &devin_desktop::DEVIN_DESKTOP_ADAPTER,
    &cloud_api::OPENAI_ADAPTER,
    &cloud_api::ANTHROPIC_ADAPTER,
    &cloud_api::GEMINI_ADAPTER,
    &cloud_api::DEEPSEEK_ADAPTER,
    &cloud_api::XAI_ADAPTER,
    &cloud_api::MISTRAL_ADAPTER,
    &cloud_api::PERPLEXITY_ADAPTER,
    &cloud_api::GROQ_ADAPTER,
    &cloud_api::CEREBRAS_ADAPTER,
    &cloud_api::DASHSCOPE_ADAPTER,
    &cloud_api::TOGETHER_ADAPTER,
    &cloud_api::FIREWORKS_ADAPTER,
    &kilo::KILO_GATEWAY_ADAPTER,
    &kilocode::KILOCODE_ADAPTER,
    &super::super::codex::OPENAI_CODEX_ADAPTER,
    &cline::CLINE_ADAPTER,
    &cline::CLINEPASS_ADAPTER,
    &command_code::COMMAND_CODE_ADAPTER,
    &muse::MUSE_ADAPTER,
    &opencode::OPENCODE_GO_ADAPTER,
    &opencode::OPENCODE_ZEN_ADAPTER,
    &openrouter::OPENROUTER_ADAPTER,
    &nvidia_nim::NVIDIA_NIM_ADAPTER,
    &freebuff::FREEBUFF_ADAPTER,
    &antigravity::ANTIGRAVITY_ADAPTER,
    &qoder::QODER_ADAPTER,
    &qoder::QODER_CN_ADAPTER,
    &kiro::KIRO_ADAPTER,
    &compat::MOONSHOT_ADAPTER,
    &compat::ZHIPU_ADAPTER,
    &compat::MINIMAX_ADAPTER,
    &compat::SAMBANOVA_ADAPTER,
    &compat::HYPERBOLIC_ADAPTER,
    &compat::DEEPINFRA_ADAPTER,
    &compat::NOVITA_ADAPTER,
    &compat::GITHUB_MODELS_ADAPTER,
    &compat::OLLAMA_ADAPTER,
    &compat::LM_STUDIO_ADAPTER,
    &compat::VLLM_ADAPTER,
    &cloud_api::SUBQ_ADAPTER,
    &azure::AZURE_ADAPTER,
    &vertex::VERTEX_ADAPTER,
];

// Same 45 concrete adapters, widened once to the narrow gateway view;
// kept beside ADAPTERS so the registry stays the single widening point.
static ADAPTER_REFS: [&'static dyn GatewayAttemptAdapter; 45] = [
    &generic::GENERIC_ADAPTER,
    &devin_cli::DEVIN_CLI_ADAPTER,
    &devin_desktop::DEVIN_DESKTOP_ADAPTER,
    &cloud_api::OPENAI_ADAPTER,
    &cloud_api::ANTHROPIC_ADAPTER,
    &cloud_api::GEMINI_ADAPTER,
    &cloud_api::DEEPSEEK_ADAPTER,
    &cloud_api::XAI_ADAPTER,
    &cloud_api::MISTRAL_ADAPTER,
    &cloud_api::PERPLEXITY_ADAPTER,
    &cloud_api::GROQ_ADAPTER,
    &cloud_api::CEREBRAS_ADAPTER,
    &cloud_api::DASHSCOPE_ADAPTER,
    &cloud_api::TOGETHER_ADAPTER,
    &cloud_api::FIREWORKS_ADAPTER,
    &kilo::KILO_GATEWAY_ADAPTER,
    &kilocode::KILOCODE_ADAPTER,
    &super::super::codex::OPENAI_CODEX_ADAPTER,
    &cline::CLINE_ADAPTER,
    &cline::CLINEPASS_ADAPTER,
    &command_code::COMMAND_CODE_ADAPTER,
    &muse::MUSE_ADAPTER,
    &opencode::OPENCODE_GO_ADAPTER,
    &opencode::OPENCODE_ZEN_ADAPTER,
    &openrouter::OPENROUTER_ADAPTER,
    &nvidia_nim::NVIDIA_NIM_ADAPTER,
    &freebuff::FREEBUFF_ADAPTER,
    &antigravity::ANTIGRAVITY_ADAPTER,
    &qoder::QODER_ADAPTER,
    &qoder::QODER_CN_ADAPTER,
    &kiro::KIRO_ADAPTER,
    &compat::MOONSHOT_ADAPTER,
    &compat::ZHIPU_ADAPTER,
    &compat::MINIMAX_ADAPTER,
    &compat::SAMBANOVA_ADAPTER,
    &compat::HYPERBOLIC_ADAPTER,
    &compat::DEEPINFRA_ADAPTER,
    &compat::NOVITA_ADAPTER,
    &compat::GITHUB_MODELS_ADAPTER,
    &compat::OLLAMA_ADAPTER,
    &compat::LM_STUDIO_ADAPTER,
    &compat::VLLM_ADAPTER,
    &cloud_api::SUBQ_ADAPTER,
    &azure::AZURE_ADAPTER,
    &vertex::VERTEX_ADAPTER,
];

pub(crate) fn adapter(adapter_id: &str) -> Option<&'static dyn ProviderAdapter> {
    ADAPTERS
        .iter()
        .copied()
        .find(|adapter| adapter.adapter_id() == adapter_id)
}

pub(crate) fn adapters() -> &'static [&'static dyn ProviderAdapter] {
    &ADAPTERS
}

/// The same lookup as [`adapter`], widened once to the narrow
/// gateway-attempt view so execution code never holds the full facade.
/// The array elements are concrete `&'static` adapters, so this widening
/// is the plain unsized coercion a trait-object cast cannot express.
pub(crate) fn gateway_attempt_adapter(
    adapter_id: &str,
) -> Option<&'static dyn GatewayAttemptAdapter> {
    ADAPTER_REFS
        .iter()
        .copied()
        .find(|adapter| adapter.adapter_id() == adapter_id)
}

/// Descriptor flags for one registered adapter. Every field is derived —
/// see the module doc — so registering a provider never requires keeping a
/// second hand-written flag set in sync.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ProviderCapabilities {
    /// The provider tracks local usage quotas (`local_quota_tracking`).
    pub quota_aware: bool,
    /// The preset catalog is authoritative for `model_catalog_authoritative`.
    pub catalog_authoritative: bool,
    /// Stale stored models are pruned on import
    /// ([`ProviderAdapter::prunes_stale_oauth_models`]).
    pub passthrough_catalog: bool,
    /// The adapter owns its transport ([`ProviderAdapter::local_transport`]).
    pub local_transport: bool,
    /// Responses are always an event stream the gateway aggregates
    /// ([`ProviderAdapter::wants_event_stream`], preset
    /// `event_stream_response`).
    pub event_stream_response: bool,
}

impl ProviderCapabilities {
    #[cfg(test)]
    fn derive(adapter: &'static dyn ProviderAdapter) -> Self {
        let adapter_id = adapter.adapter_id();
        let preset = presets::capabilities(adapter_id);
        Self {
            quota_aware: preset.is_some_and(|caps| caps.local_quota_tracking),
            catalog_authoritative: preset.is_some_and(|caps| caps.model_catalog_authoritative),
            passthrough_catalog: adapter.prunes_stale_oauth_models(),
            local_transport: adapter.local_transport().is_some(),
            event_stream_response: adapter.wants_event_stream(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ProviderDescriptor {
    pub id: &'static str,
    pub capabilities: ProviderCapabilities,
}

#[cfg(test)]
/// The ids every descriptor is derived for, in registration order. Adding a
/// provider is one entry here plus one entry in `ADAPTERS` above; the
/// contract test fails until both tables (and the preset catalog) agree.
static DESCRIPTOR_ADAPTER_IDS: [&str; 45] = [
    GENERIC_ADAPTER_ID,
    DEVIN_CLI_ADAPTER_ID,
    DEVIN_DESKTOP_ADAPTER_ID,
    CODEX_ADAPTER_ID,
    KILO_GATEWAY_ADAPTER_ID,
    KILOCODE_ADAPTER_ID,
    COMMAND_CODE_ADAPTER_ID,
    OPENCODE_GO_ADAPTER_ID,
    OPENCODE_ZEN_ADAPTER_ID,
    OPENROUTER_ADAPTER_ID,
    CLINE_ADAPTER_ID,
    CLINEPASS_ADAPTER_ID,
    NVIDIA_NIM_ADAPTER_ID,
    ANTIGRAVITY_ADAPTER_ID,
    FREEBUFF_ADAPTER_ID,
    MUSE_ADAPTER_ID,
    QODER_ADAPTER_ID,
    QODER_CN_ADAPTER_ID,
    KIRO_ADAPTER_ID,
    OPENAI_ADAPTER_ID,
    ANTHROPIC_ADAPTER_ID,
    GEMINI_ADAPTER_ID,
    DEEPSEEK_ADAPTER_ID,
    XAI_ADAPTER_ID,
    MISTRAL_ADAPTER_ID,
    PERPLEXITY_ADAPTER_ID,
    GROQ_ADAPTER_ID,
    CEREBRAS_ADAPTER_ID,
    DASHSCOPE_ADAPTER_ID,
    TOGETHER_ADAPTER_ID,
    FIREWORKS_ADAPTER_ID,
    MOONSHOT_ADAPTER_ID,
    ZHIPU_ADAPTER_ID,
    MINIMAX_ADAPTER_ID,
    SAMBANOVA_ADAPTER_ID,
    HYPERBOLIC_ADAPTER_ID,
    DEEPINFRA_ADAPTER_ID,
    NOVITA_ADAPTER_ID,
    GITHUB_MODELS_ADAPTER_ID,
    OLLAMA_ADAPTER_ID,
    LM_STUDIO_ADAPTER_ID,
    VLLM_ADAPTER_ID,
    SUBQ_ADAPTER_ID,
    AZURE_ADAPTER_ID,
    VERTEX_ADAPTER_ID,
];

#[cfg(test)]
/// Descriptors derived once from the adapter and preset tables.
fn descriptors() -> &'static [ProviderDescriptor] {
    static DESCRIPTORS: std::sync::OnceLock<Vec<ProviderDescriptor>> = std::sync::OnceLock::new();
    DESCRIPTORS.get_or_init(|| {
        DESCRIPTOR_ADAPTER_IDS
            .iter()
            .filter_map(|id| {
                adapter(id).map(|adapter| ProviderDescriptor {
                    id: adapter.adapter_id(),
                    capabilities: ProviderCapabilities::derive(adapter),
                })
            })
            .collect()
    })
}

#[cfg(test)]
/// Every registered adapter's descriptor, in registration order.
pub fn provider_descriptors() -> &'static [ProviderDescriptor] {
    descriptors()
}

#[cfg(test)]
pub fn provider_descriptor(adapter_id: &str) -> Option<&'static ProviderDescriptor> {
    descriptors()
        .iter()
        .find(|descriptor| descriptor.id == adapter_id)
}

/// Whether an adapter owns its whole transport instead of going through the
/// gateway's shared HTTP send path. Adapter-owned transports build their own
/// egress-validated clients where they use HTTP (Devin Desktop, Kiro's binary
/// EventStream upstream) or spawn a local process (Devin CLI); the send step
/// only consumes the synthesized response these adapters return. The answer
/// comes from the adapter's trait behaviour, never from a string match.
pub fn uses_local_transport(adapter_id: &str) -> bool {
    adapter(adapter_id).is_some_and(|adapter| adapter.local_transport().is_some())
}

/// Placeholder HTTP client for local-transport attempts. It is never used for
/// I/O — the send path runs the provider's own transport — but keeps the
/// attempt context shape so classification and streaming treat a local reply
/// exactly like an HTTP reply.
pub(crate) fn local_transport_client() -> reqwest::Client {
    static PLACEHOLDER: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    PLACEHOLDER.get_or_init(reqwest::Client::new).clone()
}

/// Sends one request through an adapter-owned transport and returns a
/// synthesized HTTP-shaped response. The dispatch is the adapter's own
/// [`ProviderAdapter::local_transport`] method — no `adapter_id` match
/// remains here (O-03).
#[allow(clippy::too_many_arguments)]
pub async fn send_local_upstream_request(
    services: &crate::provider_adapters::AdapterServices,
    adapter_id: &str,
    upstream_body: &Value,
    model: &str,
    request_id: &str,
    streaming: bool,
    request_timeout: Duration,
    credential_secret: Option<&str>,
    oauth_auth: Option<&super::types::OAuthRequestAuth>,
) -> Result<reqwest::Response, String> {
    let Some(adapter) = adapter(adapter_id) else {
        return Err(format!(
            "adapter '{adapter_id}' does not provide an adapter-owned transport"
        ));
    };
    let Some(transport) = adapter.local_transport() else {
        return Err(format!(
            "adapter '{adapter_id}' does not provide an adapter-owned transport"
        ));
    };
    transport(super::LocalTransportRequest {
        services,
        upstream_body,
        model,
        request_id,
        streaming,
        request_timeout,
        credential_secret,
        oauth_auth,
    })
    .await
}
