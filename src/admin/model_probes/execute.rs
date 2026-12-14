use super::*;
use crate::admin::workspace::{ProxyEgressError, resolve_provider_proxy_egress};
#[cfg(test)]
use crate::protocol::Protocol;
use crate::protocol::UpstreamProtocol;
use crate::provider_adapters::keys::ProviderApiKeyCursor;
use crate::provider_adapters::{OAuthAdapter, ProbeAdapter};

use super::handlers::{model_test_database_error, model_test_outcome_result};
use super::target::*;
use super::types::{ModelTestResult, SavedModelTestConfig};
pub(super) async fn test_one_model(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    entry: &Value,
) -> ModelTestResult {
    let (provider_id, model) = match parse_probe_target(entry) {
        Ok(target) => target,
        Err(result) => return result,
    };
    let _probe_permit =
        match acquire_probe_permit(state, gates, provider_id.clone(), model.clone()).await {
            Ok(permit) => permit,
            Err(result) => return result,
        };

    let (provider, is_saved) = match load_probe_target(state, gates, &provider_id, &model).await {
        Ok(result) => result,
        Err(result) => return result,
    };
    let Some(provider) = provider else {
        return ModelTestResult {
            provider_id,
            model,
            test_passed: false,
            status: Some(StatusCode::NOT_FOUND.as_u16()),
            latency_ms: 0,
            message: "Provider was not found".to_owned(),
            provider_response_body: None,
        };
    };
    if !is_saved {
        return ModelTestResult {
            provider_id,
            model,
            test_passed: false,
            status: Some(StatusCode::NOT_FOUND.as_u16()),
            latency_ms: 0,
            message: "Model is not saved for this provider; import the provider model list first"
                .to_owned(),
            provider_response_body: None,
        };
    }

    let connection =
        match probe_connection_config(state, gates, &provider, &provider_id, &model).await {
            Ok(config) => config,
            Err(result) => return result,
        };
    let started = std::time::Instant::now();
    let test_config = SavedModelTestConfig {
        adapter_id: &connection.adapter_id,
        base_url: &connection.base_url,
        provider_id: &provider_id,
        model: &model,
        auth_type: &connection.auth_type,
        auth_header: connection.auth_header.as_deref(),
        custom_headers: &connection.custom_headers,
        protocol: connection.protocol,
        proxy_endpoints: &connection.proxy_endpoints,
    };
    let capabilities = provider_adapters::capabilities(&connection.adapter_id);
    if capabilities.is_some_and(|capabilities| capabilities.api_keys && capabilities.oauth_accounts)
    {
        return test_mixed_credentials(state, gates, test_config, started).await;
    }

    if provider_adapters::is_oauth_only_adapter(&connection.adapter_id) {
        return test_oauth_accounts(state, gates, &provider_id, &model, &connection, started).await;
    }

    if connection.auth_type == "none" {
        let outcome = test_saved_model_credential(state, gates, test_config, None).await;
        return model_test_outcome_result(provider_id, model, started, outcome);
    }

    test_api_key_credentials(
        state,
        gates,
        &provider,
        test_config,
        provider_id.clone(),
        model.clone(),
        started,
    )
    .await
}

pub(super) async fn test_oauth_accounts(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    provider_id: &str,
    model: &str,
    connection: &ProbeConnectionConfig,
    started: std::time::Instant,
) -> ModelTestResult {
    let (mut cursor, first_account) =
        match ProviderApiKeyCursor::start(&state.db, provider_id).await {
            Ok(Some(result)) => result,
            Ok(None) => {
                return ModelTestResult {
                    provider_id: provider_id.to_owned(),
                    model: model.to_owned(),
                    test_passed: false,
                    status: Some(StatusCode::SERVICE_UNAVAILABLE.as_u16()),
                    latency_ms: 0,
                    message: "Connect a provider account before testing models".to_owned(),
                    provider_response_body: None,
                };
            }
            Err(error) => {
                return model_test_database_error(provider_id.to_owned(), model.to_owned(), error);
            }
        };
    let mut current_account = Some(first_account);
    let mut last = provider_adapters::AdapterModelTestOutcome {
        outcome: provider_adapters::TestOutcomeKind::Failed,
        status: Some(StatusCode::SERVICE_UNAVAILABLE.as_u16()),
        message: "No provider account was available".to_owned(),
        provider_response_body: None,
    };
    while let Some(account) = current_account.take() {
        last = match provider_adapters::adapter(&connection.adapter_id) {
            Some(a) => {
                a.test_oauth_model(
                    &crate::provider_adapters::AdapterServices::from_slices(state, gates),
                    &connection.base_url,
                    model,
                    &account.id,
                )
                .await
            }
            None => provider_adapters::AdapterModelTestOutcome {
                outcome: provider_adapters::TestOutcomeKind::Unsupported,
                status: None,
                message: "provider adapter is not registered".to_owned(),
                provider_response_body: None,
            },
        };
        if last.test_passed() {
            break;
        }
        current_account = match cursor.next(&state.db).await {
            Ok(account) => account,
            Err(error) => {
                return model_test_database_error(provider_id.to_owned(), model.to_owned(), error);
            }
        };
    }
    model_test_outcome_result(provider_id.to_owned(), model.to_owned(), started, last)
}

pub(super) async fn test_api_key_credentials(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    provider: &crate::infra::storage::Record,
    test_config: SavedModelTestConfig<'_>,
    provider_id: String,
    model: String,
    started: std::time::Instant,
) -> ModelTestResult {
    let (mut cursor, first_key) =
        match ProviderApiKeyCursor::start(&state.db, &provider_id).await {
            Ok(result) => result,
            Err(error) => return model_test_database_error(provider_id, model, error),
        }
        .map_or((None, None), |(cursor, key)| (Some(cursor), Some(key)));
    let mut current_key = first_key;
    let mut last_rejection = None;
    let mut had_usable_key = false;
    while let Some(key) = current_key.take() {
        let secret = match decrypt_secret(
            state.config.master_key.as_ref(),
            &crate::security::SecretContext::provider_key(&key.id),
            Some(&key.encrypted_secret),
        ) {
            Ok(secret) => secret,
            Err(error) => {
                return ModelTestResult {
                    provider_id,
                    model,
                    test_passed: false,
                    status: Some(StatusCode::INTERNAL_SERVER_ERROR.as_u16()),
                    latency_ms: 0,
                    message: error,
                    provider_response_body: None,
                };
            }
        };
        if let Some(secret) = secret {
            had_usable_key = true;
            let outcome =
                test_saved_model_credential(state, gates, test_config, Some(secret)).await;
            let retry = !outcome.test_passed()
                && matches!(
                    outcome.status,
                    Some(status)
                        if status == StatusCode::UNAUTHORIZED.as_u16()
                            || status == StatusCode::FORBIDDEN.as_u16()
                );
            if !retry {
                return model_test_outcome_result(provider_id, model, started, outcome);
            }
            last_rejection = Some(outcome);
        }
        current_key = match cursor.as_mut() {
            Some(cursor) => match cursor.next(&state.db).await {
                Ok(key) => key,
                Err(error) => return model_test_database_error(provider_id, model, error),
            },
            None => None,
        };
    }
    if let Some(outcome) = last_rejection {
        return model_test_outcome_result(provider_id, model, started, outcome);
    }
    if !had_usable_key {
        let legacy_secret = match provider.optional_bytes("secret") {
            Ok(value) => value,
            Err(error) => return model_test_database_error(provider_id, model, error),
        };
        let secret = match decrypt_secret(
            state.config.master_key.as_ref(),
            &crate::security::SecretContext::provider(&provider_id, "secret"),
            legacy_secret,
        ) {
            Ok(secret) => secret,
            Err(error) => {
                return ModelTestResult {
                    provider_id,
                    model,
                    test_passed: false,
                    status: Some(StatusCode::INTERNAL_SERVER_ERROR.as_u16()),
                    latency_ms: 0,
                    message: error,
                    provider_response_body: None,
                };
            }
        };
        if let Some(secret) = secret {
            let outcome =
                test_saved_model_credential(state, gates, test_config, Some(secret)).await;
            return model_test_outcome_result(provider_id, model, started, outcome);
        }
    }
    ModelTestResult {
        provider_id,
        model,
        test_passed: false,
        status: Some(StatusCode::SERVICE_UNAVAILABLE.as_u16()),
        latency_ms: 0,
        message: "Provider has no enabled valid API keys".to_owned(),
        provider_response_body: None,
    }
}

pub(super) async fn test_mixed_credentials(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    config: SavedModelTestConfig<'_>,
    started: std::time::Instant,
) -> ModelTestResult {
    let (mut cursor, first) = match ProviderApiKeyCursor::start(&state.db, config.provider_id).await
    {
        Ok(Some(result)) => result,
        Ok(None) => {
            return ModelTestResult {
                provider_id: config.provider_id.to_owned(),
                model: config.model.to_owned(),
                test_passed: false,
                status: Some(StatusCode::SERVICE_UNAVAILABLE.as_u16()),
                latency_ms: 0,
                message: "Connect an account or add an API key before testing models".to_owned(),
                provider_response_body: None,
            };
        }
        Err(error) => {
            return model_test_database_error(
                config.provider_id.to_owned(),
                config.model.to_owned(),
                error,
            );
        }
    };
    let mut current = Some(first);
    let mut last = provider_adapters::AdapterModelTestOutcome {
        outcome: provider_adapters::TestOutcomeKind::Failed,
        status: Some(StatusCode::SERVICE_UNAVAILABLE.as_u16()),
        message: "No provider credential was available".to_owned(),
        provider_response_body: None,
    };
    while let Some(credential) = current.take() {
        last = match credential.credential_type {
            crate::provider_adapters::keys::ProviderCredentialType::OAuth => {
                match provider_adapters::adapter(config.adapter_id) {
                    Some(a) => {
                        a.test_oauth_model(
                            &crate::provider_adapters::AdapterServices::from_slices(state, gates),
                            config.base_url,
                            config.model,
                            &credential.id,
                        )
                        .await
                    }
                    None => provider_adapters::AdapterModelTestOutcome {
                        outcome: provider_adapters::TestOutcomeKind::Unsupported,
                        status: None,
                        message: "provider adapter is not registered".to_owned(),
                        provider_response_body: None,
                    },
                }
            }
            crate::provider_adapters::keys::ProviderCredentialType::ApiKey => {
                match decrypt_secret(
                    state.config.master_key.as_ref(),
                    &crate::security::SecretContext::provider_key(&credential.id),
                    Some(&credential.encrypted_secret),
                ) {
                    Ok(Some(secret)) => {
                        test_saved_model_credential(state, gates, config, Some(secret)).await
                    }
                    Ok(None) => provider_adapters::AdapterModelTestOutcome {
                        outcome: provider_adapters::TestOutcomeKind::Failed,
                        status: None,
                        message: "Provider API key is empty".to_owned(),
                        provider_response_body: None,
                    },
                    Err(error) => {
                        return ModelTestResult {
                            provider_id: config.provider_id.to_owned(),
                            model: config.model.to_owned(),
                            test_passed: false,
                            status: Some(StatusCode::INTERNAL_SERVER_ERROR.as_u16()),
                            latency_ms: 0,
                            message: error,
                            provider_response_body: None,
                        };
                    }
                }
            }
        };
        if last.test_passed()
            || !matches!(last.status, Some(status)
                if status == StatusCode::UNAUTHORIZED.as_u16()
                    || status == StatusCode::FORBIDDEN.as_u16()
                    || status == StatusCode::TOO_MANY_REQUESTS.as_u16())
        {
            return model_test_outcome_result(
                config.provider_id.to_owned(),
                config.model.to_owned(),
                started,
                last,
            );
        }
        current = match cursor.next(&state.db).await {
            Ok(next) => next,
            Err(error) => {
                return model_test_database_error(
                    config.provider_id.to_owned(),
                    config.model.to_owned(),
                    error,
                );
            }
        };
    }
    model_test_outcome_result(
        config.provider_id.to_owned(),
        config.model.to_owned(),
        started,
        last,
    )
}

pub(super) async fn test_saved_model_credential(
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    config: SavedModelTestConfig<'_>,
    credential: Option<String>,
) -> provider_adapters::AdapterModelTestOutcome {
    let Some(protocol) = config.protocol.client_protocol() else {
        return provider_adapters::AdapterModelTestOutcome {
            outcome: provider_adapters::TestOutcomeKind::Failed,
            status: Some(StatusCode::BAD_REQUEST.as_u16()),
            message: format!(
                "Provider upstream protocol '{}' cannot be tested with an API-key model probe",
                config.protocol.as_str()
            ),
            provider_response_body: None,
        };
    };
    let credentials = [credential];
    match provider_adapters::adapter(config.adapter_id) {
        Some(a) => {
            a.test_api_key_model(provider_adapters::AdapterModelTestRequest {
                services: &crate::provider_adapters::AdapterServices::from_slices(state, gates),
                base_url: config.base_url,
                provider_id: config.provider_id,
                model: config.model,
                auth_type: config.auth_type,
                auth_header: config.auth_header,
                custom_headers: config.custom_headers,
                protocol,
                credentials: &credentials,
                proxy_endpoints: config.proxy_endpoints,
            })
            .await
        }
        None => provider_adapters::AdapterModelTestOutcome {
            outcome: provider_adapters::TestOutcomeKind::Unsupported,
            status: None,
            message: "provider adapter is not registered".to_owned(),
            provider_response_body: None,
        },
    }
}

/// Runs one OAuth model probe through the adapter, preserving the old
/// free-function guards: an unregistered adapter fails, and an adapter that
/// does not store OAuth accounts reports the typed Unsupported outcome.
async fn oauth_model_test_outcome(
    adapter_id: &str,
    state: &crate::state::AdminRuntime,
    gates: &crate::state::GatewayGates,
    base_url: &str,
    model: &str,
    credential_id: &str,
) -> provider_adapters::AdapterModelTestOutcome {
    let Some(adapter) = provider_adapters::adapter(adapter_id) else {
        return provider_adapters::AdapterModelTestOutcome {
            outcome: provider_adapters::TestOutcomeKind::Failed,
            status: None,
            message: "provider adapter is not registered".to_owned(),
            provider_response_body: None,
        };
    };
    if !adapter.requires_oauth_accounts() {
        return provider_adapters::AdapterModelTestOutcome {
            outcome: provider_adapters::TestOutcomeKind::Unsupported,
            status: None,
            message: "provider adapter does not support OAuth model tests".to_owned(),
            provider_response_body: None,
        };
    }
    adapter
        .test_oauth_model(
            &crate::provider_adapters::AdapterServices::from_slices(state, gates),
            base_url,
            model,
            credential_id,
        )
        .await
}
