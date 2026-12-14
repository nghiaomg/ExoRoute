//! Muse connected-account model probe.
//!
//! Sends the same Responses request the gateway would send, so a model test
//! measures the connected account rather than a public catalog.

use super::auth::muse as muse_oauth;
use super::*;

/// The shared probe body asks for a single output token. Muse Spark spends its
/// whole budget on hidden reasoning before emitting anything, so a one-token
/// probe would be reported as a successful model test without the model ever
/// producing an answer. Asking for a real answer keeps the test meaningful.
const PROBE_MAX_OUTPUT_TOKENS: u64 = 512;

/// Muse OAuth model probe through the shared pipeline (O-11), preserving the
/// first-use remint and the 512-token budget floor.
pub(super) async fn test_muse_oauth_model(
    adapter: &MuseAdapter,
    state: &AdapterServices,
    base_url: &str,
    model: &str,
    credential_id: &str,
) -> AdapterModelTestOutcome {
    let failed = |message: String| AdapterModelTestOutcome {
        outcome: TestOutcomeKind::Failed,
        status: None,
        message,
        provider_response_body: None,
    };
    let loaded = match muse_oauth::load_muse_account(state, credential_id).await {
        Ok(loaded) => loaded,
        Err(error) => return failed(error),
    };
    let account = match loaded.needs_remint {
        true => match remint_and_store(state, credential_id, &loaded.account).await {
            Ok(account) => account,
            Err(error) => return failed(error),
        },
        false => loaded.account,
    };
    let Some(api_key) = account.inference_key() else {
        return failed("Muse account has no inference key".to_owned());
    };
    let auth = OAuthRequestAuth {
        access_token: api_key.to_owned(),
        account_id: None,
        project_id: None,
    };
    // Muse Spark reasoning only round-trips on Responses, so the probe uses the
    // same default protocol the preset installs.
    super::model_test::test_oauth_model_pipeline(
        adapter,
        state,
        base_url,
        model,
        Protocol::Responses,
        state.config.allow_private_provider_urls,
        INFERENCE_USER_AGENT,
        auth,
        MUSE_ADAPTER_ID,
        |body| {
            body["max_output_tokens"] = serde_json::json!(PROBE_MAX_OUTPUT_TOKENS);
        },
        super::model_test::OAuthProbeResponse::Json,
    )
    .await
}
