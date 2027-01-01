use super::*;
use crate::infra::db::route_plan::{StoredRoute, load_stored_route};
use crate::protocol::Protocol;

#[derive(Deserialize)]
pub(in crate::admin) struct PreviewQuery {
    pub(super) protocol: Protocol,
}

pub(in crate::admin) async fn preview_combo(
    State(state): State<crate::state::AdminRuntime>,
    Path(id): Path<String>,
    Query(query): Query<PreviewQuery>,
) -> ApiResult {
    let route = load_stored_route(&state.db, &id, query.protocol)
        .await
        .map_err(internal)?
        .ok_or_else(|| fail(StatusCode::NOT_FOUND, "combo not found"))?;
    Ok(Json(json!(preview_stored_route(route, query.protocol))))
}

#[derive(serde::Serialize)]
struct RoutePreview {
    state: &'static str,
    strategy: String,
    targets: Vec<RoutePreviewTarget>,
}

#[derive(serde::Serialize)]
struct RoutePreviewTarget {
    provider_id: String,
    model: String,
    weight: Option<u32>,
}

fn preview_stored_route(route: StoredRoute, client_protocol: Protocol) -> RoutePreview {
    let state = if !route.enabled {
        "disabled"
    } else if !route
        .accepted_protocols
        .iter()
        .any(|p| p == client_protocol.as_str())
    {
        "unsupported_protocol"
    } else if route.flatten_issue.is_some() {
        "invalid_targets"
    } else if !route.targets.iter().any(|target| target.enabled) {
        "no_targets"
    } else {
        "ready"
    };
    let targets = if state == "ready" {
        route
            .targets
            .into_iter()
            .filter(|target| target.enabled)
            .map(|target| {
                let weight = (route.strategy == "weighted").then(|| {
                    route
                        .weights
                        .get(&format!("{}\u{0}{}", target.provider_id, target.model))
                        .copied()
                        .unwrap_or(100)
                });
                RoutePreviewTarget {
                    provider_id: target.provider_id,
                    model: target.model,
                    weight,
                }
            })
            .collect()
    } else {
        Vec::new()
    };
    RoutePreview {
        state,
        strategy: route.strategy,
        targets,
    }
}
