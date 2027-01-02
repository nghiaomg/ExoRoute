//! Proxy creation, bulk import and updates.

use super::*;

pub(in crate::admin) async fn create_proxy(
    State(state): State<crate::state::AdminRuntime>,
    Json(input): Json<ProxyInput>,
) -> ApiResult {
    let id = create_item(&state, input).await?;
    Ok(Json(json!({ "ok": true, "id": id })))
}

pub(in crate::admin) async fn bulk_create_proxies(
    State(state): State<crate::state::AdminRuntime>,
    Json(input): Json<BulkProxyInput>,
) -> ApiResult {
    if input.proxies.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "no proxies were provided"));
    }
    if input.proxies.len() > MAX_BULK_PROXIES {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            format!("at most {MAX_BULK_PROXIES} proxies may be created at once"),
        ));
    }
    if input
        .proxies
        .iter()
        .any(|proxy| proxy.endpoints.len() > MAX_PROXY_ENDPOINTS)
        || input
            .proxies
            .iter()
            .flat_map(|proxy| &proxy.endpoints)
            .any(|endpoint| {
                endpoint.secret.as_deref().is_some_and(|secret| {
                    secret.len() > crate::admin::proxies::validation::MAX_PROXY_SECRET_BYTES
                }) || endpoint.url.as_deref().is_some_and(|url| {
                    url.len() > crate::admin::proxies::validation::MAX_PROXY_ENDPOINT_URL_BYTES
                }) || endpoint.username.as_deref().is_some_and(|username| {
                    username.len() > crate::admin::proxies::validation::MAX_PROXY_USERNAME_BYTES
                })
            })
    {
        return Err(fail(
            StatusCode::BAD_REQUEST,
            "proxy endpoint input exceeds request limits",
        ));
    }
    let mut prepared = Vec::with_capacity(input.proxies.len());
    let mut ids = std::collections::HashSet::with_capacity(input.proxies.len());
    for mut proxy in input.proxies {
        if proxy.id.trim().is_empty() {
            proxy.id = resource_id(&proxy.name);
        }
        for endpoint in &mut proxy.endpoints {
            endpoint.priority = endpoint.priority.min(MAX_PROXY_ENDPOINTS as u32);
        }
        validate_proxy(&mut proxy).map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
        if !ids.insert(proxy.id.clone()) {
            return Err(fail(
                StatusCode::BAD_REQUEST,
                "bulk proxy IDs must be unique",
            ));
        }
        for endpoint in proxy.endpoints.iter_mut() {
            endpoint.secret_ciphertext = crate::security::encrypt_secret(
                state.config.master_key.as_ref(),
                &crate::security::SecretContext::proxy_endpoint(&endpoint.endpoint_id),
                endpoint.secret.as_deref().unwrap_or_default(),
            )
            .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
            endpoint.has_secret = endpoint.secret_ciphertext.is_some();
        }
        let id = proxy.id.clone();
        let pending = PendingProxy::from_input(&proxy);
        let record = proxy_record(&proxy).map_err(internal)?;
        let name_index = proxy_name_index_key(&proxy.name, &id).map_err(internal)?;
        let endpoints = proxy_endpoint_records(&proxy).map_err(internal)?;
        prepared.push((id, pending, record, name_index, endpoints));
    }

    let state_for_validation = state.clone();
    let mut prior: Vec<(String, PendingProxy)> = Vec::with_capacity(prepared.len());
    for (id, pending, _, _, _) in &prepared {
        let id_for_validation = id.clone();
        let pending_for_validation = pending.clone();
        let prior_for_validation = prior.clone();
        state_for_validation
            .db
            .read(move |transaction| {
                let store = BulkProxyValidationStore::new(
                    transaction,
                    &id_for_validation,
                    &pending_for_validation,
                    &prior_for_validation,
                );
                references::validate_pending_proxy(
                    &store,
                    &id_for_validation,
                    &pending_for_validation,
                )
                .map_err(|error| match error {
                    references::ProxyReferenceError::Storage(error) => error,
                    references::ProxyReferenceError::Issue(issue) => {
                        StorageError::Invalid(references::proxy_issue_message(&issue))
                    }
                })
            })
            .await
            .map_err(|error| match error {
                StorageError::Invalid(message) => fail(StatusCode::BAD_REQUEST, message),
                other => internal(other),
            })?;
        prior.push((id.clone(), pending.clone()));
    }

    let ids: Vec<String> = prepared.iter().map(|item| item.0.clone()).collect();
    let count = prepared.len();

    state
        .db
        .write(move |transaction| {
            let mut prior = Vec::<(String, PendingProxy)>::with_capacity(count);
            for (id, pending, record, name_index, endpoints) in &prepared {
                if transaction.proxy_record(id)?.is_some() {
                    return Err(StorageError::Conflict);
                }
                let store = BulkProxyValidationStore::new(&*transaction, id, pending, &prior);
                ensure_reference_graph(&store, id, pending)?;
                transaction.put_proxy_if_absent(id, record)?;
                transaction.put_proxy_name_index_if_absent(name_index, id)?;
                for endpoint in endpoints {
                    transaction
                        .put_proxy_endpoint_if_absent(&endpoint.endpoint_key, &endpoint.record)?;
                    if let Some(reference_index) = endpoint.reference_index.as_deref() {
                        transaction.put_proxy_endpoint_ref_index(reference_index, id)?;
                    }
                }
                prior.push((id.clone(), pending.clone()));
            }
            Ok(())
        })
        .await
        .map_err(|error| match error {
            StorageError::Conflict => fail(
                StatusCode::CONFLICT,
                "a proxy in the bulk request already exists",
            ),
            StorageError::Invalid(message) => fail(StatusCode::BAD_REQUEST, message),
            other => internal(other),
        })?;
    Ok(Json(json!({ "ok": true, "created": count, "ids": ids })))
}

async fn create_item(
    state: &crate::state::AdminRuntime,
    mut input: ProxyInput,
) -> ProxyApiResult<String> {
    validate_proxy(&mut input).map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    if input.id.trim().is_empty() {
        input.id = resource_id(&input.name);
    }
    let id = input.id.clone();
    let write_id = id.clone();
    for endpoint in input.endpoints.iter_mut() {
        endpoint.secret_ciphertext = crate::security::encrypt_secret(
            state.config.master_key.as_ref(),
            &crate::security::SecretContext::proxy_endpoint(&endpoint.endpoint_id),
            endpoint.secret.as_deref().unwrap_or_default(),
        )
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
        endpoint.has_secret = endpoint.secret_ciphertext.is_some();
    }
    let pending = PendingProxy::from_input(&input);
    validate_proxy_references(state, id.clone(), pending.clone()).await?;
    let proxy = proxy_record(&input).map_err(internal)?;
    let name_index = proxy_name_index_key(&input.name, &id).map_err(internal)?;
    let endpoints = proxy_endpoint_records(&input).map_err(internal)?;
    state
        .db
        .write(move |transaction| {
            if transaction.proxy_record(&write_id)?.is_some() {
                return Err(StorageError::Conflict);
            }
            ensure_reference_graph(&*transaction, &write_id, &pending)?;
            save_proxy(
                transaction,
                &write_id,
                &proxy,
                &name_index,
                &endpoints,
                false,
            )
        })
        .await
        .map_err(|error| match error {
            StorageError::Conflict => {
                fail(StatusCode::CONFLICT, "a proxy with this ID already exists")
            }
            other => internal(other),
        })?;
    Ok(id)
}

pub(in crate::admin) async fn update_proxy(
    State(state): State<crate::state::AdminRuntime>,
    State(gates): State<crate::state::GatewayGates>,
    Path(id): Path<String>,
    Json(mut input): Json<ProxyInput>,
) -> ApiResult {
    apply_path_id_for_update(&id, &mut input)
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    validate_proxy(&mut input).map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
    for endpoint in input.endpoints.iter_mut() {
        endpoint.secret_ciphertext = crate::security::encrypt_secret(
            state.config.master_key.as_ref(),
            &crate::security::SecretContext::proxy_endpoint(&endpoint.endpoint_id),
            endpoint.secret.as_deref().unwrap_or_default(),
        )
        .map_err(|message| fail(StatusCode::BAD_REQUEST, message))?;
        endpoint.has_secret |= endpoint.secret_ciphertext.is_some();
    }
    let id = input.id.clone();
    let pending = PendingProxy::from_input(&input);
    validate_proxy_references(&state, id.clone(), pending.clone()).await?;
    let proxy = proxy_record(&input).map_err(internal)?;
    let name_index = proxy_name_index_key(&input.name, &id).map_err(internal)?;
    let endpoints = proxy_endpoint_records(&input).map_err(internal)?;
    let cleared_id = id.clone();
    let found = state
        .db
        .write(move |transaction| {
            let Some(current) = transaction.proxy_record(&id)? else {
                return Ok(false);
            };
            ensure_reference_graph(&*transaction, &id, &pending)?;
            let old_name_index = proxy_name_index_key(current.text("name")?, &id)?;
            transaction.delete_proxy_name_index(&old_name_index)?;
            let mut updated = proxy.clone();
            updated.insert(
                "created_at",
                Field::Text(current.text("created_at")?.to_owned()),
            );
            save_proxy(transaction, &id, &updated, &name_index, &endpoints, true)?;
            Ok(true)
        })
        .await
        .map_err(internal)?;
    if !found {
        return Err(fail(StatusCode::NOT_FOUND, "proxy not found"));
    }
    // Edited endpoints invalidate the process-local live-check result.
    gates.clear_proxy_check_state(&cleared_id).await;
    Ok(Json(json!({ "ok": true })))
}
