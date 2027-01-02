//! Proxy deletion and the references that block it.

use super::*;

pub(in crate::admin) async fn delete_proxy(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
) -> ApiResult {
    let proxy_id = id.clone();
    let outcome = state
        .db
        .write(move |transaction| {
            let Some(proxy) = transaction.proxy_record(&id)? else {
                return Ok(DeleteOutcome::Missing);
            };
            if !transaction.referencing_proxies(&id)?.is_empty() {
                return Ok(DeleteOutcome::Referenced);
            }
            let provider_bindings =
                transaction.proxy_provider_bindings_page(&id, MAX_PROXY_ENDPOINTS_PAGE)?;
            if !provider_bindings.is_empty() {
                return Ok(DeleteOutcome::BoundToProvider);
            }
            let name_index = proxy_name_index_key(proxy.text("name")?, &id)?;
            transaction.delete_proxy_row(&id)?;
            transaction.delete_proxy_name_index(&name_index)?;
            let endpoints = transaction.proxy_endpoints_page(&id, MAX_PROXY_ENDPOINTS_PAGE)?;
            for (endpoint_key, endpoint) in endpoints {
                transaction.delete_proxy_endpoint(&endpoint_key)?;
                if let Some(reference) = endpoint.optional_text("ref_proxy_id")? {
                    transaction.delete_proxy_endpoint_ref_index(&proxy_endpoint_ref_index_key(
                        reference,
                        &endpoint_key,
                    )?)?;
                }
            }
            Ok(DeleteOutcome::Deleted)
        })
        .await
        .map_err(internal)?;
    match outcome {
        DeleteOutcome::Missing => Err(fail(StatusCode::NOT_FOUND, "proxy not found")),
        DeleteOutcome::Referenced => Err(delete_blocked_error(&state, &proxy_id).await),
        DeleteOutcome::BoundToProvider => Err(fail(
            StatusCode::CONFLICT,
            "This proxy is bound to a provider. Unbind it before deleting the proxy.",
        )),
        DeleteOutcome::Deleted => {
            gates.clear_proxy_runtime_state(&proxy_id).await;
            Ok(Json(json!({"ok": true})))
        }
    }
}

/// Why a proxy deletion did or did not happen.
enum DeleteOutcome {
    Deleted,
    Missing,
    Referenced,
    BoundToProvider,
}

async fn delete_blocked_error(
    state: &crate::state::AdminRuntime,
    proxy_id: &str,
) -> (StatusCode, Json<Value>) {
    let proxy_id = proxy_id.to_owned();
    let names = state
        .db
        .read({
            let proxy_id = proxy_id.clone();
            move |transaction| referencing_proxy_names(transaction, &proxy_id)
        })
        .await
        .unwrap_or_else(|error| {
            tracing::warn!(
                %error,
                proxy_id,
                "could not look up proxies referencing a proxy being deleted; reporting the generic block message"
            );
            Vec::new()
        });
    let message = match names.len() {
        0 => "This proxy is embedded by another proxy. Remove the embedded references before deleting it.".to_owned(),
        1 => format!(
            "This proxy is embedded by {}. Remove the embedded reference before deleting it.",
            names[0]
        ),
        _ => format!(
            "This proxy is embedded by {}. Remove the embedded references before deleting it.",
            names.join(", ")
        ),
    };
    fail(StatusCode::CONFLICT, message)
}
