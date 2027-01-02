use super::capture::Capture;
use super::*;
use crate::infra::db::fields::{
    provider_fields as pf, provider_model_fields as pmf, route_fields as rf,
    route_target_fields as rtf,
};
use crate::infra::db::stores::{ProviderModelStore, ProviderReadStore};
use crate::state::BudgetReservation;
use axum::extract::Query;
use serde::Deserialize;

const MODEL_SNAPSHOT_EPOCH: u64 = 1;
fn model_scope_key(scope: Option<&ApiKeyScope>) -> String {
    scope.map_or_else(
        || "unscoped".to_owned(),
        |scope| {
            format!(
                "{:?}|{:?}",
                scope.allowed_provider_ids(),
                scope.stored_model_rules()
            )
        },
    )
}

pub async fn health() -> Json<Value> {
    Json(json!({"status":"ok","service":"exoroute","version":env!("CARGO_PKG_VERSION")}))
}

pub async fn readiness(
    State(db): State<crate::infra::storage::Database>,
    State(telemetry): State<crate::infra::telemetry::Telemetry>,
) -> Response {
    let database_ready = db.is_healthy()
        && tokio::time::timeout(
            Duration::from_secs(1),
            db.read(|transaction| {
                transaction
                    .storage_format_version()?
                    .map(|_| ())
                    .ok_or_else(|| {
                        StorageError::Invalid("storage format version is missing".to_owned())
                    })
            }),
        )
        .await
        .is_ok_and(|result| result.is_ok());
    let workers_ready = !telemetry.is_closed();
    let ready = database_ready && workers_ready;
    let status = if ready {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    (
        status,
        Json(json!({"status": if ready {"ready"} else {"not_ready"},"service":"exoroute","version":env!("CARGO_PKG_VERSION")})),
    )
        .into_response()
}

pub async fn api_root() -> Json<Value> {
    Json(json!({
        "service": "exoroute",
        "version": "v1",
        "endpoints": ["/v1/chat/completions", "/v1/responses", "/v1/messages", "/v1/models", "/v1/streams/{stream_id}"],
        "stream_continuity": {"resume":"GET /v1/streams/{stream_id} with Last-Event-ID", "cancel":"DELETE /v1/streams/{stream_id}"}
    }))
}

/// Gives a client request one identity for all of its upstream attempts. A
/// request without a usable `x-request-id` gets a generated one here, so every
/// retry and failover round logs under the same id instead of minting its own.
pub(in crate::gateway) fn ensure_request_id(headers: &mut axum::http::HeaderMap) {
    let usable = headers
        .get("x-request-id")
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| !value.trim().is_empty() && value.len() <= 128);
    if usable {
        return;
    }
    if let Ok(value) = axum::http::HeaderValue::from_str(&uuid::Uuid::new_v4().to_string()) {
        headers.insert("x-request-id", value);
    }
}

pub async fn require_api_key(
    State(state): State<crate::state::GatewayRuntime>,
    mut request: Request<Body>,
    next: Next,
) -> Response {
    let admin = &state.admin;
    let gates = &state.gates;
    let runtime = &state.runtime;
    let telemetry = &state.telemetry;
    let process = &state.process;
    if admin
        .admin_password_change_required
        .load(std::sync::atomic::Ordering::Acquire)
    {
        return gateway_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "change the admin password before enabling gateway traffic",
        );
    }

    // Refuse an address that exhausted its failure budget before any key lookup.
    let peer_ip = crate::security::client_ip::client_ip(&request, admin.config.trust_proxy_headers);
    let blocked = gates.gateway_auth_failure_limiter.peek(&peer_ip);
    if !blocked.allowed {
        return rate_limited_response(blocked.retry_after);
    }

    match authenticate_client(&state, request.headers()).await {
        Ok(authenticated) => {
            let AuthenticatedClient {
                key_id: api_key_id,
                scope,
                rpm,
                budgeted,
                capture: capture_requested,
            } = authenticated;
            let budget_reservation = if budgeted {
                match BudgetReservation::acquire(&gates.budget_reservations, &api_key_id) {
                    Some(reservation) => Some(reservation),
                    None => {
                        return rate_limited_response(Some(std::time::Duration::from_secs(1)));
                    }
                }
            } else {
                None
            };
            if let Some(rpm) = rpm {
                let decision = gates.key_rpm_limiter.check_with_policy(
                    &api_key_id,
                    RateLimitPolicy::FixedWindow {
                        max_requests: u32::try_from(rpm).unwrap_or(u32::MAX),
                        window: std::time::Duration::from_secs(60),
                    },
                );
                if !decision.allowed {
                    return rate_limited_response(decision.retry_after);
                }
            }
            let (operational_settings, permit, rate_limit_remaining, rate_limit_limit) = {
                let runtime = runtime
                    .operational_settings
                    .read()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                let policy = RateLimitPolicy::TokenBucket {
                    capacity: runtime.settings.gateway_key_capacity,
                    refill_tokens: runtime.settings.gateway_key_refill_tokens,
                    refill_interval: runtime.settings.gateway_key_refill_interval,
                };
                let decision = gates
                    .gateway_key_limiter
                    .check_with_policy(&api_key_id, policy);
                if !decision.allowed {
                    return attach_rate_limit_headers(
                        rate_limited_response(decision.retry_after),
                        runtime.settings.gateway_key_capacity,
                        0,
                    );
                }
                let permit = match gates.gateway_in_flight.clone().try_acquire_owned() {
                    Some(permit) => permit,
                    None => {
                        return gateway_error(
                            StatusCode::SERVICE_UNAVAILABLE,
                            "gateway is at its in-flight request limit; retry shortly",
                        );
                    }
                };
                (
                    runtime.settings,
                    permit,
                    decision.remaining,
                    runtime.settings.gateway_key_capacity,
                )
            };
            let body_processing_permit = if request.method() == axum::http::Method::POST {
                match tokio::time::timeout(
                    operational_settings
                        .upstream
                        .gateway_body_processing_queue_timeout,
                    gates.gateway_body_processing.clone().acquire_owned(),
                )
                .await
                {
                    Ok(permit) => Some(permit),
                    Err(_) => {
                        return gateway_error(
                            StatusCode::SERVICE_UNAVAILABLE,
                            "gateway request processing is busy; retry shortly",
                        );
                    }
                }
            } else {
                None
            };
            if let Some(permit) = body_processing_permit {
                let (parts, body) = request.into_parts();
                let mut chunks = body.into_data_stream();
                let body_stream = async_stream::stream! {
                    let _permit = permit;
                    while let Some(chunk) = chunks.next().await {
                        yield chunk;
                    }
                };
                request = Request::from_parts(parts, Body::from_stream(body_stream));
            }
            ensure_request_id(request.headers_mut());
            let analytics = (request.method() == axum::http::Method::POST
                && matches!(
                    request.uri().path(),
                    "/v1/chat/completions" | "/v1/responses" | "/v1/messages"
                ))
            .then(|| telemetry.start_request(api_key_id.clone()));
            request.extensions_mut().insert(GatewayRequestContext {
                resource_limits: runtime.gateway_resource_limits(),
                operational_settings,
                api_key_id: api_key_id.clone(),
                api_key_scope: scope,
                analytics: analytics.clone(),
            });
            let capture = match (&analytics, admin.config.master_key) {
                (Some(analytics), Some(master_key)) if capture_requested => {
                    let protocol = match request.uri().path() {
                        "/v1/responses" => Protocol::Responses,
                        "/v1/messages" => Protocol::Messages,
                        _ => Protocol::ChatCompletions,
                    };
                    Some(Capture::new(
                        gates.db.clone(),
                        master_key,
                        analytics.row_id(),
                        protocol,
                    ))
                }
                _ => None,
            };
            if let Some(capture) = &capture {
                let (parts, body) = request.into_parts();
                request = Request::from_parts(parts, capture.request_body(body));
            }
            process
                .request_count_handle()
                .fetch_add(1, Ordering::Relaxed);
            state.record_api_key_usage(api_key_id);
            let response = next.run(request).await;
            let response = match analytics {
                Some(analytics) if !analytics.completion_is_deferred() => {
                    track_analytics_response(response, analytics)
                }
                _ => response,
            };
            let response =
                attach_rate_limit_headers(response, rate_limit_limit, rate_limit_remaining);
            let (mut parts, body) = response.into_parts();
            let live = parts.extensions.remove::<RequestLiveGuard>();
            let body_stream = async_stream::stream! {
                let _permit = permit;
                let _live = live;
                let _budget_reservation = budget_reservation;
                let mut chunks = body.into_data_stream();
                while let Some(chunk) = chunks.next().await {
                    yield chunk;
                }
            };
            let body = Body::from_stream(body_stream);
            let body = match capture {
                Some(capture) => capture.response_body(body),
                None => body,
            };
            Response::from_parts(parts, body)
        }
        Err(response) if response.status() == StatusCode::UNAUTHORIZED => {
            let decision = gates.gateway_auth_failure_limiter.check(&peer_ip);
            if !decision.allowed {
                rate_limited_response(decision.retry_after)
            } else {
                *response
            }
        }
        Err(response) => *response,
    }
}

async fn build_public_models(
    db: &crate::infra::storage::Database,
    scope: Option<Arc<ApiKeyScope>>,
) -> Result<Vec<Value>, StorageError> {
    db.read(move |transaction| {
        let routes = transaction.all_routes(MAX_PUBLIC_MODEL_RECORDS + 1)?;
        let providers = transaction.all_providers(MAX_PUBLIC_MODEL_RECORDS + 1)?;
        let provider_models = transaction.all_provider_models(MAX_PUBLIC_MODEL_RECORDS + 1)?;
        if routes.len() > MAX_PUBLIC_MODEL_RECORDS
            || providers.len() > MAX_PUBLIC_MODEL_RECORDS
            || provider_models.len() > MAX_PUBLIC_MODEL_RECORDS
        {
            return Err(StorageError::Busy);
        }
        // Routes reachable through at least one allowed provider. The scan
        // runs only for keys that restrict providers.
        let scoped_route_ids = match &scope {
            Some(scope) if !scope.allowed_provider_ids().is_empty() => {
                let targets = transaction.all_route_targets(MAX_PUBLIC_MODEL_RECORDS + 1)?;
                if targets.len() > MAX_PUBLIC_MODEL_RECORDS {
                    return Err(StorageError::Busy);
                }
                let mut allowed = std::collections::HashSet::new();
                for (_, target) in targets {
                    if !target.boolean(rtf::ENABLED)? {
                        continue;
                    }
                    if let Some(provider_id) = target.optional_text(rtf::PROVIDER_ID)?
                        && scope.allows_provider(provider_id)
                    {
                        allowed.insert(target.text(rtf::ROUTE_ID)?.to_owned());
                    }
                }
                Some(allowed)
            }
            _ => None,
        };
        let mut models = Vec::with_capacity(routes.len().saturating_add(provider_models.len()));
        let mut seen = std::collections::HashSet::with_capacity(
            routes.len().saturating_add(provider_models.len()),
        );
        for (_, route) in routes {
            if route.boolean(rf::ENABLED)? {
                let id = route.text(rf::ID)?.to_owned();
                if scope
                    .as_deref()
                    .is_some_and(|scope| !scope.allows_model(&id))
                {
                    continue;
                }
                if scoped_route_ids
                    .as_ref()
                    .is_some_and(|allowed| !allowed.contains(&id))
                {
                    continue;
                }
                if seen.insert(id.clone()) {
                    models
                        .push(json!({"id":id,"object":"model","created":0,"owned_by":"exoroute"}));
                }
            }
        }

        let mut enabled_providers = std::collections::HashMap::with_capacity(providers.len());
        for (_, provider) in providers {
            if provider.boolean(pf::ENABLED)? {
                let provider_id = provider.text(pf::ID)?.to_owned();
                let prefix = provider
                    .optional_text(pf::MODEL_PREFIX)?
                    .filter(|value| !value.trim().is_empty())
                    .map(str::trim)
                    .map(str::to_ascii_lowercase)
                    .unwrap_or_else(|| provider_id.to_ascii_lowercase());
                enabled_providers.insert(provider_id, prefix);
            }
        }
        let mut aliases = Vec::with_capacity(provider_models.len());
        for (_, provider_model) in provider_models {
            let provider_id = provider_model.text(pmf::PROVIDER_ID)?;
            let Some(prefix) = enabled_providers.get(provider_id) else {
                continue;
            };
            if scope
                .as_deref()
                .is_some_and(|scope| !scope.allows_provider(provider_id))
            {
                continue;
            }
            let model = provider_model.text(pmf::MODEL)?;
            aliases.push((prefix.clone(), model.to_owned()));
        }
        aliases.sort_by(|left, right| {
            (&left.0, left.1.to_lowercase(), &left.1).cmp(&(
                &right.0,
                right.1.to_lowercase(),
                &right.1,
            ))
        });
        for (prefix, model) in aliases {
            let id = format!("{prefix}/{model}");
            if scope
                .as_deref()
                .is_some_and(|scope| !scope.allows_model(&id))
            {
                continue;
            }
            if seen.insert(id.clone()) {
                if models.len() == MAX_PUBLIC_MODEL_RECORDS {
                    return Err(StorageError::Busy);
                }
                models.push(json!({"id":id,"object":"model","created":0,"owned_by":prefix}));
            }
        }
        Ok(models)
    })
    .await
}

pub async fn models(
    State(gates): State<crate::state::GatewayGates>,
    request: Request<Body>,
) -> Response {
    match cached_public_models(&gates, request_key_scope(&request)).await {
        Ok(models) => Json(json!({"object":"list","data":models.as_ref()})).into_response(),
        Err(error) => gateway_database_error(error),
    }
}

/// The model list is shared by the OpenAI-shaped and Gemini-shaped discovery
/// routes. The key scope is an authorization snapshot taken during
/// authentication; a scoped key only discovers models it may actually call.
fn request_key_scope(request: &Request<Body>) -> Option<Arc<ApiKeyScope>> {
    request
        .extensions()
        .get::<GatewayRequestContext>()
        .map(|context| context.api_key_scope.clone())
}

async fn cached_public_models(
    gates: &crate::state::GatewayGates,
    scope: Option<Arc<ApiKeyScope>>,
) -> Result<Arc<Vec<Value>>, StorageError> {
    let epoch = MODEL_SNAPSHOT_EPOCH;
    let key = format!("{}|{epoch}:{}", "db", model_scope_key(scope.as_deref()));
    if let Some(snapshot) = gates.model_snapshots.get(&key, epoch).await {
        return Ok(snapshot);
    }
    let models = Arc::new(build_public_models(&gates.db, scope).await?);
    gates
        .model_snapshots
        .insert(key, epoch, Arc::clone(&models))
        .await;
    Ok(models)
}

pub async fn gemini_models(
    State(gates): State<crate::state::GatewayGates>,
    request: Request<Body>,
) -> Response {
    match cached_public_models(&gates, request_key_scope(&request)).await {
        Ok(models) => {
            let models = models
                .iter()
                .filter_map(|model| model.get("id").and_then(Value::as_str))
                .map(|id| {
                    json!({
                        "name": format!("models/{id}"),
                        "displayName": id,
                        "supportedGenerationMethods": ["generateContent", "streamGenerateContent"],
                    })
                })
                .collect::<Vec<Value>>();
            Json(json!({"models": models})).into_response()
        }
        Err(error) => gateway_database_error(error),
    }
}

#[derive(Debug, Deserialize)]
pub struct GeminiQuery {
    alt: Option<String>,
}

/// Gemini puts the method after the model in the final path segment, as
/// `{model}:{method}`. Only the two generation methods are routed.
pub(in crate::gateway) fn parse_gemini_model_action(
    model_action: &str,
) -> Result<(&str, bool), String> {
    let (model, method) = model_action
        .rsplit_once(':')
        .filter(|(model, _)| !model.is_empty())
        .ok_or_else(|| format!("unsupported Gemini method '{model_action}'"))?;
    match method {
        "generateContent" => Ok((model, false)),
        "streamGenerateContent" => Ok((model, true)),
        other => Err(format!("unsupported Gemini method '{other}'")),
    }
}

pub async fn gemini_generate_content(
    State(state): State<crate::state::GatewayRuntime>,
    Path(model_action): Path<String>,
    Query(query): Query<GeminiQuery>,
    request: Request<Body>,
) -> Response {
    let (model, stream) = match parse_gemini_model_action(&model_action) {
        Ok(parsed) => parsed,
        Err(message) => {
            return gateway_error_for(
                Protocol::GoogleGenerateContent,
                StatusCode::NOT_FOUND,
                &message,
            );
        }
    };
    // Gemini clients read streams as server-sent events. The JSON-array framing
    // of the default streamGenerateContent response is not implemented, so it is
    // refused explicitly rather than answered with a different framing.
    if stream && query.alt.as_deref() != Some("sse") {
        return gateway_error_for(
            Protocol::GoogleGenerateContent,
            StatusCode::BAD_REQUEST,
            "streamGenerateContent requires alt=sse; JSON-array streaming is not supported",
        );
    }
    let (headers, mut body, execution_settings) = match gateway_json_request(request).await {
        Ok(request) => request,
        Err(response) => return *response,
    };
    let Some(fields) = body.as_object_mut() else {
        return gateway_error_for(
            Protocol::GoogleGenerateContent,
            StatusCode::BAD_REQUEST,
            "request body must be a JSON object",
        );
    };
    fields.insert("model".to_owned(), Value::String(model.to_owned()));
    fields.insert("stream".to_owned(), Value::Bool(stream));
    handle_request_with_limits_and_owner(
        state,
        headers,
        body,
        Protocol::GoogleGenerateContent,
        execution_settings,
    )
    .await
}

pub async fn chat_completions(
    State(state): State<crate::state::GatewayRuntime>,
    request: Request<Body>,
) -> Response {
    let (headers, body, execution_settings) = match gateway_json_request(request).await {
        Ok(request) => request,
        Err(response) => return *response,
    };
    handle_request_with_limits_and_owner(
        state,
        headers,
        body,
        Protocol::ChatCompletions,
        execution_settings,
    )
    .await
}
pub async fn responses(
    State(state): State<crate::state::GatewayRuntime>,
    request: Request<Body>,
) -> Response {
    let (headers, body, execution_settings) = match gateway_json_request(request).await {
        Ok(request) => request,
        Err(response) => return *response,
    };
    handle_request_with_limits_and_owner(
        state,
        headers,
        body,
        Protocol::Responses,
        execution_settings,
    )
    .await
}
pub async fn messages(
    State(state): State<crate::state::GatewayRuntime>,
    request: Request<Body>,
) -> Response {
    let (headers, body, execution_settings) = match gateway_json_request(request).await {
        Ok(request) => request,
        Err(response) => return *response,
    };
    handle_request_with_limits_and_owner(
        state,
        headers,
        body,
        Protocol::Messages,
        execution_settings,
    )
    .await
}

pub async fn resume_stream(
    State(gates): State<crate::state::GatewayGates>,
    State(runtime): State<crate::state::RuntimeState>,
    State(state): State<crate::state::GatewayRuntime>,
    Path(run_id): Path<String>,
    Extension(context): Extension<GatewayRequestContext>,
    headers: HeaderMap,
) -> Response {
    let after = match headers.get("last-event-id") {
        None => 0,
        Some(value) => match value
            .to_str()
            .ok()
            .and_then(|value| value.parse::<i64>().ok())
        {
            Some(sequence) if sequence >= 0 => sequence,
            _ => {
                return gateway_error(
                    StatusCode::BAD_REQUEST,
                    "Last-Event-ID must be a non-negative integer",
                );
            }
        },
    };
    let snapshot = match continuity::load_run_with_settings(
        &gates.db,
        &run_id,
        &context.api_key_id,
        runtime.operational_settings().settings.upstream,
    )
    .await
    {
        Ok(Some(snapshot)) => snapshot,
        Ok(None) => return gateway_error(StatusCode::NOT_FOUND, "stream run not found"),
        Err(error) => return gateway_database_error(error),
    };
    if after > snapshot.latest_sequence {
        return gateway_error(
            StatusCode::BAD_REQUEST,
            "Last-Event-ID is ahead of the stream",
        );
    }
    continuity::resume_response(state, run_id, context.api_key_id, after)
}

pub async fn cancel_stream(
    State(gates): State<crate::state::GatewayGates>,
    State(runtime): State<crate::state::RuntimeState>,
    Path(run_id): Path<String>,
    Extension(context): Extension<GatewayRequestContext>,
) -> Response {
    let snapshot = match continuity::load_run_with_settings(
        &gates.db,
        &run_id,
        &context.api_key_id,
        runtime.operational_settings().settings.upstream,
    )
    .await
    {
        Ok(Some(snapshot)) => snapshot,
        Ok(None) => return gateway_error(StatusCode::NOT_FOUND, "stream run not found"),
        Err(error) => return gateway_database_error(error),
    };
    if snapshot.status != "running" {
        return gateway_error(StatusCode::CONFLICT, "stream is already finished");
    }
    if !gates.request_stream_cancellation(&run_id) {
        return gateway_error(StatusCode::CONFLICT, "stream task is no longer active");
    }
    (
        StatusCode::ACCEPTED,
        Json(json!({"ok":true,"status":"cancellation_requested","stream_id":run_id})),
    )
        .into_response()
}
