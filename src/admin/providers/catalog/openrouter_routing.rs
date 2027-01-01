//! OpenRouter provider preferences saved per model: which upstream providers
//! OpenRouter may route to, and whether it may fall back to others.

use super::super::*;
use crate::infra::db::openrouter_routing::OpenRouterRouting;
use crate::infra::db::stores::ProviderModelStore;
use crate::infra::db::stores::ProviderReadStore;
use crate::infra::db::stores::ProviderStoreMut;
use crate::infra::storage::StorageError;
use crate::provider_adapters::OPENROUTER_ADAPTER_ID;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct OpenRouterRoutingInput {
    pub(crate) model: String,
    pub(crate) only: Vec<String>,
    pub(crate) allow_fallbacks: Option<bool>,
}

pub(crate) async fn update_openrouter_routing(
    State(state): State<crate::state::AdminRuntime>,
    Path(id): Path<String>,
    Json(input): Json<OpenRouterRoutingInput>,
) -> ApiResult {
    if input.model.trim().is_empty() || input.model.len() > 256 {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "provider model must be non-empty and no longer than 256 bytes",
        ));
    }
    let only = OpenRouterRouting::normalize_only(&input.only)
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    let routing = OpenRouterRouting {
        only,
        allow_fallbacks: input.allow_fallbacks,
    };
    let response = json!({
        "model": input.model,
        "only": routing.only,
        "allow_fallbacks": routing.allow_fallbacks,
    });
    let provider_id = id.clone();
    let model = input.model;
    let result = state
        .db
        .write(move |transaction| {
            let provider = transaction
                .provider_record(&provider_id)?
                .ok_or(StorageError::NotFound)?;
            ensure_provider_not_deleting(&provider)?;
            if provider.text("adapter_id")? != OPENROUTER_ADAPTER_ID {
                return Err(StorageError::Invalid(
                    "OpenRouter routing is only available for OpenRouter providers".to_owned(),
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
            routing.write_to_record(&mut record)?;
            transaction.put_provider_model_by_key(&model_key, &record)?;
            Ok(())
        })
        .await;
    match result {
        Ok(()) => Ok(Json(response)),
        Err(StorageError::NotFound) => Err(fail(
            StatusCode::NOT_FOUND,
            "provider or saved model not found",
        )),
        Err(StorageError::Invalid(message)) => Err(fail(StatusCode::BAD_REQUEST, message)),
        Err(error) => Err(internal(error)),
    }
}
