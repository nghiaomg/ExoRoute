//! Kilo Code OAuth model probe.
//!
//! Sends the same Chat Completions request the gateway would send, so a model
//! test measures the connected account rather than a public catalog.

use super::auth::kilocode as kilocode_oauth;
use super::*;

/// Kilo Code OAuth model probe through the shared pipeline (O-11). Private
/// provider URLs follow the installation setting, as this probe always did.
pub(super) async fn test_kilocode_oauth_model(
    adapter: &KilocodeAdapter,
    state: &AdapterServices,
    base_url: &str,
    model: &str,
    credential_id: &str,
) -> AdapterModelTestOutcome {
    let auth = match kilocode_oauth::account_for_use(state, credential_id).await {
        Ok(account) => OAuthRequestAuth {
            access_token: account.access_token,
            account_id: None,
            project_id: None,
        },
        Err(error) => {
            return AdapterModelTestOutcome {
                outcome: TestOutcomeKind::Failed,
                status: None,
                message: error,
                provider_response_body: None,
            };
        }
    };
    super::model_test::test_oauth_model_pipeline(
        adapter,
        state,
        base_url,
        model,
        Protocol::ChatCompletions,
        state.config.allow_private_provider_urls,
        concat!("ExoRoute/", env!("CARGO_PKG_VERSION")),
        auth,
        KILOCODE_ADAPTER_ID,
        |_| {},
        super::model_test::OAuthProbeResponse::Json,
    )
    .await
}
