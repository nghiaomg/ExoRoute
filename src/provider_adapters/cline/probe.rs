use super::auth::cline::{self as cline_oauth};
use super::*;

/// Cline OAuth model probe through the shared pipeline (O-11): Chat
/// Completions JSON, private URLs denied (the historical Cline policy),
/// standard probe user agent.
pub(super) async fn test_cline_oauth_model(
    adapter: &ClineAdapter,
    state: &AdapterServices,
    base_url: &str,
    model: &str,
    credential_id: &str,
) -> AdapterModelTestOutcome {
    let auth = match cline_oauth::account_for_use(state, credential_id).await {
        Ok(account) => OAuthRequestAuth {
            access_token: account.access_token,
            account_id: account.account_id,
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
        false,
        concat!("ExoRoute/", env!("CARGO_PKG_VERSION")),
        auth,
        "bearer",
        |_| {},
        super::model_test::OAuthProbeResponse::Json,
    )
    .await
}
