//! Per-model upstream-protocol routing reads and writes.
//!
//! The routing table maps a saved model to its upstream protocol override;
//! effective protocol resolution falls back to adapter defaults.

use super::models_list::{decode_provider_model_cursor, encode_provider_model_cursor};
use super::*;
use crate::infra::db::fields::provider_model_fields as pmf;
use crate::infra::db::stores::ProviderModelStore;
use crate::infra::db::stores::ProviderReadStore;
use crate::infra::db::stores::ProviderStoreMut;
use crate::infra::storage::{Field, StorageError};
use crate::provider_adapters::OpenRouterProviderRouting;

#[derive(Debug, Serialize)]
struct ProviderModelRoutingView {
    model: String,
    upstream_protocol: Option<String>,
    override_protocol: Option<String>,
    effective_upstream_protocol: Option<String>,
    routing_configured: bool,
    provider_routing: Option<Value>,
}

#[derive(Debug, Default, Deserialize)]
pub(crate) struct ProviderModelRoutingPageQuery {
    pub(crate) cursor: Option<String>,
    pub(crate) limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ProviderModelRoutingInput {
    pub(crate) model: String,
    pub(crate) upstream_protocol: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ProviderModelProviderRoutingInput {
    pub(crate) model: String,
    pub(crate) provider_routing: Option<Value>,
}

pub(crate) async fn list_provider_model_routing(
    State(state): State<crate::state::AdminRuntime>,
    Path(id): Path<String>,
    Query(query): Query<ProviderModelRoutingPageQuery>,
) -> ApiResult {
    let limit = query.limit.unwrap_or(DEFAULT_PROVIDER_MODEL_PAGE_SIZE);
    if !(1..=MAX_PROVIDER_MODEL_PAGE_SIZE).contains(&limit) {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider model page size must be between 1 and 50",
        ));
    }
    let cursor = query
        .cursor
        .as_deref()
        .map(decode_provider_model_cursor)
        .transpose()?;
    let index_prefix = crate::infra::db::provider_model_index_prefix(&id).map_err(internal)?;
    if cursor
        .as_deref()
        .is_some_and(|key| !key.starts_with(&index_prefix))
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider model cursor does not belong to this provider",
        ));
    }

    let provider_id = id.clone();
    let _prefix = index_prefix;
    let (adapter_id, rows) = state
        .db
        .read(move |transaction| {
            let Some(provider) = transaction.provider_record(&provider_id)? else {
                return Ok((None, Vec::new()));
            };
            if provider_is_deleting(&provider)? {
                return Ok((None, Vec::new()));
            }
            let adapter_id = provider.text("adapter_id")?.to_owned();
            let after = cursor.as_deref();
            let index_rows = transaction.provider_model_names_after(
                &provider_id,
                after,
                limit.saturating_add(1),
            )?;
            let mut models = Vec::with_capacity(index_rows.len());
            for (index_key, model) in index_rows {
                let record = transaction
                    .provider_model_record(&provider_id, &model)?
                    .ok_or_else(|| {
                        StorageError::Invalid(
                            "provider model index points to a missing model".to_owned(),
                        )
                    })?;
                if record.text("provider_id")? != provider_id || record.text("model")? != model {
                    return Err(StorageError::Invalid(
                        "provider model record does not match its index".to_owned(),
                    ));
                }
                models.push((
                    index_key,
                    model,
                    record
                        .optional_text("upstream_protocol")?
                        .map(str::to_owned),
                    record
                        .optional_text(pmf::OPENROUTER_PROVIDER_ROUTING)?
                        .map(str::to_owned),
                ));
            }
            Ok((Some(adapter_id), models))
        })
        .await
        .map_err(internal)?;
    let Some(adapter_id) = adapter_id else {
        return Err(fail(StatusCode::NOT_FOUND, "provider not found"));
    };
    let has_more = rows.len() > limit;
    let page_rows = rows.into_iter().take(limit).collect::<Vec<_>>();
    let next_cursor = if has_more {
        page_rows
            .last()
            .map(|(index_key, _, _, _)| encode_provider_model_cursor(index_key))
    } else {
        None
    };
    let models = page_rows
        .into_iter()
        .map(|(_, model, saved_override, routing_text)| {
            let saved_protocol = saved_override
                .as_deref()
                .map(parse_upstream_protocol)
                .transpose()?;
            if saved_protocol.is_some_and(|protocol| {
                !provider_adapters::supports_upstream_protocol(&adapter_id, protocol)
            }) {
                return Err(internal(StorageError::Invalid(
                    "stored provider model protocol is not supported by its adapter".to_owned(),
                )));
            }
            let effective = saved_protocol.or_else(|| {
                provider_adapters::model_upstream_protocol(&adapter_id, &model).filter(|protocol| {
                    provider_adapters::supports_upstream_protocol(&adapter_id, *protocol)
                })
            });
            let saved_protocol = saved_protocol.map(|protocol| protocol.as_str().to_owned());
            let provider_routing = if adapter_id == crate::provider_adapters::OPENROUTER_ADAPTER_ID
            {
                routing_text
                    .as_deref()
                    .map(|text| {
                        OpenRouterProviderRouting::parse_stored(text)
                            .and_then(|routing| routing.to_value())
                            .map_err(|message| internal(StorageError::Invalid(message)))
                    })
                    .transpose()?
            } else {
                None
            };
            Ok(ProviderModelRoutingView {
                model,
                upstream_protocol: saved_protocol.clone(),
                override_protocol: saved_protocol,
                effective_upstream_protocol: effective.map(|protocol| protocol.as_str().to_owned()),
                routing_configured: effective.is_some(),
                provider_routing,
            })
        })
        .collect::<Result<Vec<_>, (StatusCode, Json<Value>)>>()?;
    let supported_protocols = [
        crate::protocol::UpstreamProtocol::ChatCompletions,
        crate::protocol::UpstreamProtocol::Responses,
        crate::protocol::UpstreamProtocol::Messages,
        crate::protocol::UpstreamProtocol::GoogleGenerateContent,
    ]
    .into_iter()
    .filter(|protocol| provider_adapters::supports_upstream_protocol(&adapter_id, *protocol))
    .map(|protocol| protocol.as_str())
    .collect::<Vec<_>>();
    Ok(Json(json!({
        "models": models,
        "supported_protocols": supported_protocols,
        "next_cursor": next_cursor,
    })))
}

pub(crate) async fn update_provider_model_routing(
    State(state): State<crate::state::AdminRuntime>,
    Path(id): Path<String>,
    Json(input): Json<ProviderModelRoutingInput>,
) -> ApiResult {
    if input.model.trim().is_empty() || input.model.len() > 256 {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider model must be non-empty and no longer than 256 bytes",
        ));
    }
    let protocol = input
        .upstream_protocol
        .as_deref()
        .map(parse_upstream_protocol)
        .transpose()?;
    let provider_id = id.clone();
    let model = input.model;
    let response_model = model.clone();
    let result = state
        .db
        .write(move |transaction| {
            let provider = transaction
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            ensure_provider_not_deleting(&provider)?;
            let adapter_id = provider.text("adapter_id")?;
            if let Some(protocol) = protocol
                && !provider_adapters::supports_upstream_protocol(adapter_id, protocol)
            {
                return Err(StorageError::Invalid(
                    "upstream protocol is not supported by this provider adapter".to_owned(),
                ));
            }
            match transaction.provider_model_by_name(&provider_id, &model)? {
                Some(indexed_model) if indexed_model == model => {}
                Some(_) => {
                    return Err(StorageError::Invalid(
                        "provider model index does not match its model record".to_owned(),
                    ));
                }
                None => return Err(StorageError::NotFound),
            }
            let model_key = crate::infra::db::provider_model_key(&provider_id, &model)?;
            let mut record = transaction
                .provider_model_record(&provider_id, &model)?
                .ok_or(StorageError::NotFound)?;
            if record.text("provider_id")? != provider_id || record.text("model")? != model {
                return Err(StorageError::Invalid(
                    "provider model record does not match its key".to_owned(),
                ));
            }
            record.insert(
                "upstream_protocol",
                protocol
                    .map(|value| Field::Text(value.as_str().to_owned()))
                    .unwrap_or(Field::Null),
            );
            transaction.put_provider_model_by_key(&model_key, &record)?;
            Ok(())
        })
        .await;
    match result {
        Ok(()) => Ok(Json(json!({
            "model": response_model,
            "upstream_protocol": protocol.map(|value| value.as_str()),
        }))),
        Err(StorageError::NotFound) => Err(fail(
            StatusCode::NOT_FOUND,
            "provider or saved model not found",
        )),
        Err(StorageError::Invalid(message))
            if message == "upstream protocol is not supported by this provider adapter" =>
        {
            Err(fail(StatusCode::BAD_REQUEST, message))
        }
        Err(error) => Err(internal(error)),
    }
}

/// Persist the OpenRouter `provider` object for one saved model.
///
/// Validation runs before the transaction opens; a bad payload never reaches
/// LMDB and an unsupported adapter is rejected explicitly.
pub(crate) async fn update_provider_model_provider_routing(
    State(state): State<crate::state::AdminRuntime>,
    Path(id): Path<String>,
    Json(input): Json<ProviderModelProviderRoutingInput>,
) -> ApiResult {
    if input.model.trim().is_empty() || input.model.len() > 256 {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider model must be non-empty and no longer than 256 bytes",
        ));
    }
    let value = input.provider_routing.clone().unwrap_or(Value::Null);
    let routing = OpenRouterProviderRouting::parse_input(&value)
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    let stored = routing
        .as_ref()
        .map(OpenRouterProviderRouting::to_stored_text)
        .transpose()
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    let response_routing = routing
        .as_ref()
        .map(OpenRouterProviderRouting::to_value)
        .transpose()
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    let provider_id = id.clone();
    let model = input.model;
    let response_model = model.clone();
    let result = state
        .db
        .write(move |transaction| {
            let provider = transaction
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            ensure_provider_not_deleting(&provider)?;
            if provider.text("adapter_id")? != crate::provider_adapters::OPENROUTER_ADAPTER_ID {
                return Err(StorageError::Invalid(
                    "provider routing is only supported by OpenRouter adapters".to_owned(),
                ));
            }
            match transaction.provider_model_by_name(&provider_id, &model)? {
                Some(indexed_model) if indexed_model == model => {}
                Some(_) => {
                    return Err(StorageError::Invalid(
                        "provider model index does not match its model record".to_owned(),
                    ));
                }
                None => return Err(StorageError::NotFound),
            }
            let model_key = crate::infra::db::provider_model_key(&provider_id, &model)?;
            let mut record = transaction
                .provider_model_record(&provider_id, &model)?
                .ok_or(StorageError::NotFound)?;
            if record.text("provider_id")? != provider_id || record.text("model")? != model {
                return Err(StorageError::Invalid(
                    "provider model record does not match its key".to_owned(),
                ));
            }
            record.insert(
                pmf::OPENROUTER_PROVIDER_ROUTING,
                stored.clone().map(Field::Text).unwrap_or(Field::Null),
            );
            transaction.put_provider_model_by_key(&model_key, &record)?;
            Ok(())
        })
        .await;
    match result {
        Ok(()) => Ok(Json(json!({
            "model": response_model,
            "provider_routing": response_routing,
        }))),
        Err(StorageError::NotFound) => Err(fail(
            StatusCode::NOT_FOUND,
            "provider or saved model not found",
        )),
        Err(StorageError::Invalid(message))
            if message == "provider routing is only supported by OpenRouter adapters" =>
        {
            Err(fail(StatusCode::BAD_REQUEST, message))
        }
        Err(error) => Err(internal(error)),
    }
}

fn parse_upstream_protocol(
    value: &str,
) -> Result<crate::protocol::UpstreamProtocol, (StatusCode, Json<Value>)> {
    value
        .parse()
        .map_err(|_| fail(StatusCode::BAD_REQUEST, "unsupported upstream protocol"))
}
