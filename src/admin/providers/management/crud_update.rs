use super::super::super::{ApiResult, fail, internal};
use super::super::{
    ProviderRecordData,
    custom_headers::{custom_headers_for_input, encrypt_custom_headers},
    ensure_provider_not_deleting, notify_enabled_provider_count_changed,
    provider_model_prefix_value, provider_name_index_key, provider_prefix_index_key,
    provider_record,
    provider_view::{ProviderInput, ProviderKeyStrategyInput, ProviderThinkingSettingsInput},
    validation::{
        effective_adapter_id, normalized_provider_auth_header, normalized_provider_logo_url,
        provider_keys, updated_local_rpm_target, validate_provider,
    },
};
use crate::infra::db::providers::{
    DEFAULT_KEY_STRATEGY, KEY_STRATEGY_ROUND_ROBIN, ProviderApiKeyRecordData,
    adapter_is_auth_none_only, normalized_provider_model_prefix_for_adapter,
    provider_api_key_record, store_provider_api_key, stored_custom_headers, stored_key_strategy,
    stored_thinking_settings,
};
use crate::infra::db::stores::ProviderReadStore;
#[cfg(test)]
use crate::infra::storage::Record;
use crate::{
    infra::db::stores::ProviderStoreMut,
    infra::storage::{Field, StorageError},
    provider_adapters,
    security::{SecretContext, encrypt_secret},
};
use axum::{
    Json,
    extract::{Extension, Path, State},
    http::{HeaderMap, StatusCode},
};
use serde_json::json;

/// Whether a provider update would send its stored credentials somewhere new:
/// a different scheme, host or port, or a different proxy. An unparseable
/// stored origin counts as changed, so the check fails closed.
fn provider_route_changed(
    stored_base_url: &str,
    next_base_url: &str,
    stored_proxy_id: Option<&str>,
    proxy_update: &super::super::provider_view::ProxyBindingUpdate,
) -> bool {
    let origin_changed = match (
        reqwest::Url::parse(stored_base_url),
        reqwest::Url::parse(next_base_url),
    ) {
        (Ok(stored), Ok(next)) => {
            stored.scheme() != next.scheme()
                || stored.host_str() != next.host_str()
                || stored.port_or_known_default() != next.port_or_known_default()
        }
        _ => true,
    };
    let proxy_changed = match proxy_update {
        super::super::provider_view::ProxyBindingUpdate::Unchanged => false,
        super::super::provider_view::ProxyBindingUpdate::Clear => stored_proxy_id.is_some(),
        super::super::provider_view::ProxyBindingUpdate::Set(value) => {
            stored_proxy_id != Some(value.trim())
        }
    };
    origin_changed || proxy_changed
}

pub(crate) async fn update_provider(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
    headers: HeaderMap,
    context: Option<Extension<crate::state::AdminRequestContext>>,
    Json(input): Json<ProviderInput>,
) -> ApiResult {
    if id != input.id {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "path id must match provider id",
        ));
    }
    let adapter_id = effective_adapter_id(&input);
    validate_provider(
        &input,
        &adapter_id,
        state.config.allow_private_provider_urls,
    )?;
    let provider_id = id.clone();
    let provider_state = state
        .db
        .read(move |transaction| transaction.provider_record(&provider_id))
        .await
        .map_err(internal)?
        .ok_or_else(|| fail(StatusCode::NOT_FOUND, "provider not found"))?;
    ensure_provider_not_deleting(&provider_state).map_err(internal)?;
    let stored_base_url = provider_state
        .text("base_url")
        .map_err(internal)?
        .to_owned();
    let stored_proxy_id = provider_state
        .optional_text("proxy_id")
        .map_err(internal)?
        .map(str::to_owned);
    if provider_route_changed(
        &stored_base_url,
        input.base_url.trim_end_matches('/'),
        stored_proxy_id.as_deref(),
        &input.proxy_id,
    ) {
        super::super::super::sessions::require_step_up(
            &state,
            &headers,
            context.as_ref().map(|Extension(context)| context),
            crate::state::AdminStepUpScope::ProviderEndpointChange,
        )
        .await?;
    }
    let existing_custom_headers =
        stored_custom_headers(&provider_state, state.config.master_key.as_ref())
            .map_err(|error| fail(StatusCode::INTERNAL_SERVER_ERROR, error))?;
    let custom_headers_were_updated = input.custom_headers.is_some();
    let normalized_custom_headers =
        custom_headers_for_input(input.custom_headers.as_deref(), &existing_custom_headers)
            .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?
            .unwrap_or(existing_custom_headers);
    let encrypted_custom_headers = if custom_headers_were_updated {
        encrypt_custom_headers(
            &normalized_custom_headers,
            &id,
            state.config.master_key.as_ref(),
        )
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?
    } else {
        None
    };
    let model_prefix = match input.model_prefix.as_deref() {
        Some(value) => normalized_provider_model_prefix_for_adapter(Some(value), &id, &adapter_id)
            .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?,
        None => provider_model_prefix_value(&provider_state, &id).map_err(internal)?,
    };
    if provider_state.text("adapter_id").map_err(internal)? != adapter_id {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider adapter cannot be changed after the provider is created",
        ));
    }
    let local_rpm_target =
        updated_local_rpm_target(&input, &provider_state, &adapter_id).map_err(internal)?;
    let supported = serde_json::to_string(&input.supported_protocols).map_err(internal)?;
    let keys = provider_keys(&input);
    let effective_auth_type = if adapter_is_auth_none_only(&adapter_id) {
        // Auth-none-only transports (local CLI, env-var credentials) keep
        // auth_type "none" even if stray keys were supplied.
        "none"
    } else if provider_adapters::is_oauth_only_adapter(&adapter_id) {
        crate::admin::providers::validation::oauth_default_auth_type(&adapter_id)?
    } else if input.auth_type != "none" {
        input.auth_type.as_str()
    } else if provider_state.integer("api_key_count").map_err(internal)? > 0 {
        if provider_state.text("auth_type").map_err(internal)? == "none" {
            "bearer"
        } else {
            provider_state.text("auth_type").map_err(internal)?
        }
    } else if !keys.is_empty() {
        "bearer"
    } else {
        "none"
    };
    // Optional thinking/key-strategy updates ride the same request so a
    // failure cannot leave a half-saved provider: validation happens here,
    // before any write, and the write transaction below applies all fields.
    let requested_thinking = match (&input.thinking_mode, &input.thinking_override) {
        (Some(mode), _) => Some(
            crate::protocol::parse_thinking_handling(mode, input.thinking_override.as_deref())
                .map(|_| (mode.clone(), input.thinking_override.clone()))
                .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?,
        ),
        (None, Some(_)) => {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "thinking_override requires thinking_mode",
            ));
        }
        (None, None) => None,
    };
    let requested_key_strategy = match &input.key_strategy {
        Some(strategy)
            if strategy == DEFAULT_KEY_STRATEGY || strategy == KEY_STRATEGY_ROUND_ROBIN =>
        {
            Some(strategy.clone())
        }
        Some(_) => {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "strategy must be priority or round_robin",
            ));
        }
        None => None,
    };
    let auth_header =
        normalized_provider_auth_header(input.auth_header.as_deref(), effective_auth_type);
    let key_ids: Vec<String> = (0..keys.len())
        .map(|_| uuid::Uuid::new_v4().to_string())
        .collect();
    let encrypted_keys = keys
        .iter()
        .enumerate()
        .map(|(index, key)| {
            encrypt_secret(
                state.config.master_key.as_ref(),
                &SecretContext::provider_key(&key_ids[index]),
                key,
            )
            .map_err(|error| fail(StatusCode::BAD_REQUEST, error))
            .and_then(|secret| {
                secret.ok_or_else(|| fail(StatusCode::BAD_REQUEST, "provider API key is empty"))
            })
        })
        .collect::<Result<Vec<_>, _>>()?;
    let mut key_tests = Vec::with_capacity(keys.len());
    for (index, key) in keys.iter().enumerate() {
        let test = super::super::probes::test_provider_credential(
            &adapter_id,
            provider_adapters::AdapterApiKeyRequest {
                services: &crate::provider_adapters::AdapterServices::from_slices(&state, &gates),
                base_url: &input.base_url,
                auth_type: effective_auth_type,
                auth_header: auth_header.as_deref(),
                custom_headers: &normalized_custom_headers,
                preferred_protocol: &input.preferred_protocol,
                credential: key,
            },
        )
        .await;
        key_tests.push(json!({"index":index,"test_passed":test.test_passed,"test_state":test.test_state,"status":test.status,"message":test.message,"warning":test.warning}));
    }
    let timestamp = crate::infra::db::utc_timestamp_now().map_err(internal)?;
    let name_index = provider_name_index_key(&input.name, &id).map_err(internal)?;
    let prefix_index = provider_prefix_index_key(&model_prefix).map_err(internal)?;
    let base_url = input.base_url.trim_end_matches('/').to_owned();
    let logo_url = normalized_provider_logo_url(&input);
    let name = input.name.clone();
    let preferred_protocol = input.preferred_protocol.clone();
    let enabled = input.enabled;
    let live_state_changed = provider_state.boolean("enabled").map_err(internal)? != enabled;
    let requested_proxy_change = input.proxy_id.clone();
    let requested_proxy_id = match &requested_proxy_change {
        super::super::provider_view::ProxyBindingUpdate::Unchanged => provider_state
            .optional_text("proxy_id")
            .map_err(internal)?
            .map(str::to_owned),
        super::super::provider_view::ProxyBindingUpdate::Clear => None,
        super::super::provider_view::ProxyBindingUpdate::Set(value) => {
            let normalized = value.trim();
            if normalized.is_empty() {
                return Err(fail(StatusCode::BAD_REQUEST, "proxy id must not be empty"));
            }
            Some(normalized.to_owned())
        }
    };
    if let Some(proxy_id) = requested_proxy_id.as_deref() {
        state
            .db
            .read({
                let proxy_id = proxy_id.to_owned();
                move |transaction| {
                    crate::admin::proxies::ensure_proxy_bindable(transaction, &proxy_id)
                }
            })
            .await
            .map_err(|error| fail(StatusCode::BAD_REQUEST, error.to_string()))?;
    }
    let adapter_id = adapter_id.clone();
    let model_prefix = model_prefix.clone();
    let supported = supported.clone();
    let effective_auth_type = effective_auth_type.to_owned();
    let requested_proxy_change = requested_proxy_change.clone();
    let mut key_records = Vec::with_capacity(encrypted_keys.len());
    for (index, (secret, test)) in encrypted_keys.iter().zip(key_tests.iter()).enumerate() {
        let key_id = key_ids[index].clone();
        let key_name = if index == 0 {
            "Added key".to_owned()
        } else {
            format!("Added key {}", index + 1)
        };
        key_records.push(provider_api_key_record(ProviderApiKeyRecordData {
            id: &key_id,
            provider_id: &id,
            name: &key_name,
            secret,
            last_error: test["message"]
                .as_str()
                .filter(|_| test["test_passed"] == false),
            last_test_passed: test["test_passed"].as_bool().unwrap_or(false),
            last_test_state: if test["test_state"] == "deferred" {
                "deferred"
            } else {
                "completed"
            },
            last_test_status: test["status"].as_i64(),
            tested_at: &timestamp,
            created_at: &timestamp,
        }));
    }
    state
        .db
        .write(move |transaction| {
            let current = transaction
                .provider_record(&id)?
                .ok_or(StorageError::NotFound)?;
            ensure_provider_not_deleting(&current)?;
            let (stored_thinking_mode, stored_thinking_override) =
                stored_thinking_settings(&current)?;
            let stored_key_strategy = stored_key_strategy(&current)?;
            let (thinking_mode, thinking_override) = match &requested_thinking {
                Some((mode, override_text)) => (mode.clone(), override_text.clone()),
                None => (stored_thinking_mode, stored_thinking_override),
            };
            let key_strategy = requested_key_strategy
                .clone()
                .unwrap_or(stored_key_strategy);
            if current.text("adapter_id")? != adapter_id {
                return Err(StorageError::Invalid(
                    "provider adapter cannot be changed after the provider is created".to_owned(),
                ));
            }
            let current_proxy_id = current.optional_text("proxy_id")?.map(str::to_owned);
            let previous_proxy_id = current_proxy_id.as_deref();
            let next_proxy_id = match requested_proxy_change.clone() {
                super::super::provider_view::ProxyBindingUpdate::Unchanged => {
                    current_proxy_id.clone()
                }
                super::super::provider_view::ProxyBindingUpdate::Clear => None,
                super::super::provider_view::ProxyBindingUpdate::Set(value) => {
                    Some(value.trim().to_owned())
                }
            };
            if let Some(proxy_id) = next_proxy_id.as_deref() {
                crate::admin::proxies::ensure_proxy_bindable_write(transaction, proxy_id)?;
            }
            crate::admin::proxies::set_provider_proxy_binding(
                transaction,
                &id,
                previous_proxy_id,
                next_proxy_id.as_deref(),
            )?;
            let old_name_index = provider_name_index_key(current.text("name")?, &id)?;
            let old_prefix = provider_model_prefix_value(&current, &id)?;
            let old_prefix_index = provider_prefix_index_key(&old_prefix)?;
            if let Some(existing_id) = transaction.provider_prefix_owner(&prefix_index)?
                && existing_id != id
            {
                return Err(StorageError::Conflict);
            }
            let mut updated = provider_record(ProviderRecordData {
                id: &id,
                name: &name,
                base_url: &base_url,
                logo_url: logo_url.as_deref(),
                model_prefix: &model_prefix,
                adapter_id: &adapter_id,
                enabled,
                auth_type: &effective_auth_type,
                auth_header: auth_header.as_deref(),
                custom_headers: if custom_headers_were_updated {
                    encrypted_custom_headers.as_deref()
                } else {
                    current.optional_bytes("custom_headers")?
                },
                preferred_protocol: &preferred_protocol,
                supported_protocols: &supported,
                thinking_mode: &thinking_mode,
                thinking_override: thinking_override.as_deref(),
                key_strategy: &key_strategy,
                created_at: current.text("created_at")?,
                updated_at: &timestamp,
                api_key_count: current.integer("api_key_count")?,
                invalid_api_key_count: current.integer("invalid_api_key_count")?,
                model_count: current.integer("model_count")?,
                local_rpm_target,
                proxy_id: next_proxy_id.as_deref(),
            });
            if let Some(secret) = current.field("secret") {
                updated.insert("secret", secret.clone());
            }
            transaction.delete_provider_name_index(&old_name_index)?;
            transaction.delete_provider_prefix_index(&old_prefix_index)?;
            transaction.put_provider(&id, &updated)?;
            transaction.put_provider_name_index_if_absent_for_id(&name_index, &id)?;
            transaction.put_provider_prefix_index(&prefix_index, &id)?;
            for record in &key_records {
                store_provider_api_key(transaction, record)?;
                let mut provider = transaction
                    .provider_record(&id)?
                    .ok_or(StorageError::NotFound)?;
                let count = provider
                    .integer("api_key_count")?
                    .checked_add(1)
                    .ok_or_else(|| {
                        StorageError::Invalid("provider API key count overflowed".to_owned())
                    })?;
                provider.insert("api_key_count", Field::I64(count));
                transaction.put_provider(&id, &provider)?;
            }
            Ok(())
        })
        .await
        .map_err(|error| match error {
            StorageError::Conflict => fail(
                StatusCode::CONFLICT,
                "provider is being deleted or its model prefix is already assigned",
            ),
            StorageError::NotFound => fail(StatusCode::NOT_FOUND, "provider not found"),
            other => internal(other),
        })?;
    if live_state_changed {
        notify_enabled_provider_count_changed(&state, &gates).await;
    }
    Ok(Json(json!({"ok":true,"key_tests":key_tests})))
}

pub(crate) async fn update_provider_thinking_settings(
    State(state): State<crate::state::AdminRuntime>,
    Path(provider_id): Path<String>,
    Json(input): Json<ProviderThinkingSettingsInput>,
) -> ApiResult {
    crate::protocol::parse_thinking_handling(&input.mode, input.override_text.as_deref())
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    let timestamp = crate::infra::db::utc_timestamp_now().map_err(internal)?;
    let ProviderThinkingSettingsInput {
        mode,
        override_text,
    } = input;
    state
        .db
        .write(move |transaction| {
            let mut provider = transaction
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            ensure_provider_not_deleting(&provider)?;
            provider.insert("thinking_mode", Field::Text(mode.clone()));
            provider.insert(
                "thinking_override",
                override_text
                    .clone()
                    .map(Field::Text)
                    .unwrap_or(Field::Null),
            );
            provider.insert("updated_at", Field::Text(timestamp.clone()));
            transaction.put_provider(&provider_id, &provider)
        })
        .await
        .map_err(|error| match error {
            StorageError::NotFound => fail(StatusCode::NOT_FOUND, "provider not found"),
            StorageError::Conflict => fail(
                StatusCode::CONFLICT,
                "provider is being deleted and cannot be updated",
            ),
            other => internal(other),
        })?;
    Ok(Json(json!({"ok":true})))
}

/// Switches how the gateway picks the first key of a provider request. The
/// stored value is read per request, so the change applies to the next request
/// without restarting the process.
pub(crate) async fn update_provider_key_strategy(
    State(state): State<crate::state::AdminRuntime>,
    Path(provider_id): Path<String>,
    Json(input): Json<ProviderKeyStrategyInput>,
) -> ApiResult {
    let strategy = input.strategy;
    if strategy != DEFAULT_KEY_STRATEGY && strategy != KEY_STRATEGY_ROUND_ROBIN {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "strategy must be priority or round_robin",
        ));
    }
    let timestamp = crate::infra::db::utc_timestamp_now().map_err(internal)?;
    let response = strategy.clone();
    state
        .db
        .write(move |transaction| {
            let mut provider = transaction
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            ensure_provider_not_deleting(&provider)?;
            provider.insert("key_strategy", Field::Text(strategy.clone()));
            provider.insert("updated_at", Field::Text(timestamp.clone()));
            transaction.put_provider(&provider_id, &provider)
        })
        .await
        .map_err(|error| match error {
            StorageError::NotFound => fail(StatusCode::NOT_FOUND, "provider not found"),
            StorageError::Conflict => fail(
                StatusCode::CONFLICT,
                "provider is being deleted and cannot be updated",
            ),
            other => internal(other),
        })?;
    Ok(Json(json!({"ok":true,"strategy":response})))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::admin::providers::*;
    use crate::support::test_support::TestDatabase;

    async fn seed_strategy_provider(database: &TestDatabase, id: &str, deleting: bool) {
        let id = id.to_owned();
        database
            .db
            .write(move |transaction| {
                let mut provider = Record::new()
                    .with("id", Field::Text(id.clone()))
                    .with("name", Field::Text(format!("Provider {id}")))
                    .with("adapter_id", Field::Text("generic".to_owned()))
                    .with("enabled", Field::Bool(false));
                if deleting {
                    provider.insert("deleting", Field::Bool(true));
                    provider.insert("deletion_phase", Field::Text("api_keys".to_owned()));
                }
                transaction.put_provider(&id, &provider)
            })
            .await
            .expect("seed provider");
    }

    async fn stored_strategy(state: &AppState, provider_id: &str) -> Option<String> {
        let provider_id = provider_id.to_owned();
        state
            .db()
            .read(move |transaction| {
                let Some(record) = transaction.provider_record(&provider_id)? else {
                    return Ok(None);
                };
                Ok(record.optional_text("key_strategy")?.map(str::to_owned))
            })
            .await
            .expect("read provider")
    }

    fn strategy_input(strategy: &str) -> Json<ProviderKeyStrategyInput> {
        Json(ProviderKeyStrategyInput {
            strategy: strategy.to_owned(),
        })
    }

    #[tokio::test]
    async fn key_strategy_endpoint_stores_supported_strategies_and_rejects_unknown_ones() {
        let database = TestDatabase::open().await;
        let state = AppState::new(database.config(), database.db.clone());
        seed_strategy_provider(&database, "provider", false).await;

        let (status, _) = update_provider_key_strategy(
            State(state.admin.clone()),
            Path("provider".to_owned()),
            strategy_input("random"),
        )
        .await
        .expect_err("unknown strategy is rejected");
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(stored_strategy(&state, "provider").await, None);

        let response = update_provider_key_strategy(
            State(state.admin.clone()),
            Path("provider".to_owned()),
            strategy_input(KEY_STRATEGY_ROUND_ROBIN),
        )
        .await
        .expect("round robin is stored");
        assert_eq!(response.0["strategy"], KEY_STRATEGY_ROUND_ROBIN);
        assert_eq!(
            stored_strategy(&state, "provider").await.as_deref(),
            Some(KEY_STRATEGY_ROUND_ROBIN)
        );

        let response = update_provider_key_strategy(
            State(state.admin.clone()),
            Path("provider".to_owned()),
            strategy_input(DEFAULT_KEY_STRATEGY),
        )
        .await
        .expect("the default strategy is stored");
        assert_eq!(response.0["strategy"], DEFAULT_KEY_STRATEGY);
        assert_eq!(
            stored_strategy(&state, "provider").await.as_deref(),
            Some(DEFAULT_KEY_STRATEGY)
        );

        let (status, _) = update_provider_key_strategy(
            State(state.admin.clone()),
            Path("missing".to_owned()),
            strategy_input(KEY_STRATEGY_ROUND_ROBIN),
        )
        .await
        .expect_err("unknown provider is rejected");
        assert_eq!(status, StatusCode::NOT_FOUND);

        seed_strategy_provider(&database, "deleting", true).await;
        let (status, _) = update_provider_key_strategy(
            State(state.admin.clone()),
            Path("deleting".to_owned()),
            strategy_input(KEY_STRATEGY_ROUND_ROBIN),
        )
        .await
        .expect_err("a provider marked for deletion is rejected");
        assert_eq!(status, StatusCode::CONFLICT);
    }
}
