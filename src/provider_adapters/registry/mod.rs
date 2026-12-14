//! The adapter registry: registration tables plus shared adapter types.
//!
//! `types` is the vocabulary (presets, outcomes, request contexts) and
//! `catalog` is the single registration point: the 44 adapters, their
//! derived descriptors, and local-transport dispatch through the trait.

mod catalog;
mod types;

pub(super) use crate::provider_adapters::traits::AdapterFuture;
pub use crate::provider_adapters::traits::{
    AdapterError, ApiKeyAuthAssistAdapter, CredentialPolicyAdapter, DiscoveryAdapter,
    EventStreamAdapter, LocalTransportRequest, OAuthAdapter, ProbeAdapter, ProviderAdapter,
    RetryAction, TestOutcomeKind, UsageAdapter,
};
pub use catalog::{
    ProviderCapabilities, ProviderDescriptor, provider_descriptor, provider_descriptors,
    send_local_upstream_request, uses_local_transport,
};
pub(crate) use catalog::{adapter, adapters, gateway_attempt_adapter, local_transport_client};
pub use types::{
    AdapterApiKeyRequest, AdapterCapabilities, AdapterDeviceAuthorization, AdapterDevicePoll,
    AdapterKeyTestOutcome, AdapterModelTestOutcome, AdapterModelTestRequest, AdapterOAuthAccount,
    AdapterRequestContext, ApiKeyAuthCallback, ModelDiscoveryResult, OAuthRequestAuth,
    ProviderCategory, ProviderLabel, ProviderModelPage, ProviderPreset, UpstreamAuthContext,
};
