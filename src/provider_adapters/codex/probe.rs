use super::*;

/// Codex OAuth model probe through the shared pipeline (O-11): Responses
/// protocol, event-stream response, private URLs denied.
pub(crate) async fn test_oauth_model_impl(
    adapter: &dyn OAuthModelProbe,
    state: &AdapterServices,
    base_url: &str,
    model: &str,
    credential_id: &str,
) -> AdapterModelTestOutcome {
    let auth = match adapter
        .resolve_oauth_request_auth(state, credential_id)
        .await
    {
        Ok(Some(auth)) => auth,
        Ok(None) => {
            return AdapterModelTestOutcome {
                outcome: TestOutcomeKind::Failed,
                status: None,
                message: "provider OAuth account is unavailable".to_owned(),
                provider_response_body: None,
            };
        }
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
        Protocol::Responses,
        false,
        concat!("ExoRoute/", env!("CARGO_PKG_VERSION")),
        auth,
        crate::provider_adapters::default_auth_type(adapter.adapter_id()).unwrap_or("none"),
        |_| {},
        super::model_test::OAuthProbeResponse::EventStream,
    )
    .await
}
