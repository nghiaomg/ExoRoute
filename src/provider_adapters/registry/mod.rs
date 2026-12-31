//! The adapter registry: registration tables plus shared adapter types.
//!
//! `types` is the vocabulary (presets, outcomes, request contexts) and
//! `catalog` is the single registration point: the 45 adapters, their
//! derived descriptors, and local-transport dispatch through the trait.

mod catalog;
mod types;

pub use crate::provider_adapters::traits::{LocalTransportRequest, TestOutcomeKind};
#[cfg(test)]
pub use catalog::provider_descriptor;
#[cfg(test)]
#[cfg(test)]
pub use catalog::provider_descriptors;
pub(crate) use catalog::{adapter, adapters, gateway_attempt_adapter, local_transport_client};
pub use catalog::{send_local_upstream_request, uses_local_transport};
pub use types::{
    AdapterApiKeyRequest, AdapterCapabilities, AdapterDeviceAuthorization, AdapterDevicePoll,
    AdapterKeyTestOutcome, AdapterModelTestOutcome, AdapterModelTestRequest, AdapterOAuthAccount,
    AdapterRequestContext, ApiKeyAuthCallback, ModelDiscoveryResult, OAuthRequestAuth,
    ProviderCategory, ProviderLabel, ProviderModelPage, ProviderPreset, UpstreamAuthContext,
};
