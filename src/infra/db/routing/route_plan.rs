use super::openrouter_routing::OpenRouterRouting;
use super::{
    fields::{provider_model_fields as pmf, route_fields as rf, route_target_fields as rtf},
    stores::{ProviderModelStore, RouteStore},
};
use crate::{
    config::{MAX_COMBO_NESTING_DEPTH, MAX_ROUTE_TARGETS},
    infra::storage::{Database, Field, ReadTxn, Record, StorageError},
    protocol::{Protocol, UpstreamProtocol},
};

/// One dispatch target.
///
/// Target priority is not carried here: it only orders the list, and the stored
/// key order already does that once the route is flattened, so the order of the
/// list is the priority.
#[derive(Clone)]
pub(crate) struct Target {
    pub(crate) provider_id: String,
    pub(crate) model: String,
    pub(crate) protocol: Option<UpstreamProtocol>,
    pub(crate) model_protocol: Option<UpstreamProtocol>,
    /// OpenRouter provider preferences saved on this provider model. Applied
    /// only when the target's adapter is OpenRouter.
    pub(crate) openrouter: Option<OpenRouterRouting>,
    pub(crate) enabled: bool,
    /// Reasoning effort parsed from a `-{effort}` suffix on a
    /// provider-prefixed model alias (`cx/gpt-6-luna-max`). `None` for route
    /// targets and for aliases that matched a saved model exactly.
    pub(crate) effort: Option<String>,
}

/// Quota-aware routing rules of one combo; all off by default.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct QuotaRules {
    /// Headroom at or below this percent is kept for priority API keys.
    pub(crate) reserve_percent: Option<u8>,
    /// Providers at or below this percent are tried last.
    pub(crate) avoid_percent: Option<u8>,
    /// Try providers whose quota resets soon first.
    pub(crate) prefer_reset: bool,
}

impl QuotaRules {
    pub(crate) fn active(self) -> bool {
        self != Self::default()
    }

    pub(crate) fn from_record(route: &Record) -> Result<Self, StorageError> {
        let percent = |name: &str| -> Result<Option<u8>, StorageError> {
            Ok(route
                .optional_integer(name)?
                .and_then(|value| u8::try_from(value).ok())
                .filter(|value| (1..=99).contains(value)))
        };
        Ok(Self {
            reserve_percent: percent(rf::QUOTA_RESERVE_PERCENT)?,
            avoid_percent: percent(rf::QUOTA_AVOID_PERCENT)?,
            prefer_reset: matches!(route.field(rf::QUOTA_PREFER_RESET), Some(Field::Bool(true))),
        })
    }
}

pub(crate) struct StoredRoute {
    pub(crate) enabled: bool,
    pub(crate) route_id: String,
    pub(crate) strategy: String,
    pub(crate) weights: std::collections::HashMap<String, u32>,
    pub(crate) retry_until_success: bool,
    pub(crate) quota_rules: QuotaRules,
    pub(crate) accepted_protocols: Vec<String>,
    pub(crate) targets: Vec<Target>,
    /// Set when the stored target list cannot be routed as written. The save
    /// path rejects every case, so this is the safety net for data that did not
    /// come through it: an imported backup, a hand-edited database, or a graph
    /// that changed after it was checked.
    pub(crate) flatten_issue: Option<FlattenIssue>,
}

/// Why a stored route's nested combo references could not be flattened.
#[derive(Clone, Debug)]
pub(crate) enum FlattenIssue {
    /// The flattened list would hold more targets than a request may use.
    TooManyTargets { expanded: usize },
    /// A nested reference points at a combo that is not stored.
    Missing { combo_id: String },
    /// Nested references form a loop.
    Cycle { combo_id: String },
    /// Nested references go deeper than the supported nesting.
    Depth { combo_id: String },
}

impl FlattenIssue {
    /// The combo the issue is about, when it is about one combo.
    pub(crate) fn combo_id(&self) -> Option<&str> {
        match self {
            Self::TooManyTargets { .. } => None,
            Self::Missing { combo_id } | Self::Cycle { combo_id } | Self::Depth { combo_id } => {
                Some(combo_id)
            }
        }
    }
}

pub(crate) async fn load_stored_route(
    db: &Database,
    route_id: &str,
    client_protocol: Protocol,
) -> Result<Option<StoredRoute>, StorageError> {
    let route_id = route_id.to_owned();
    db.read(move |transaction| {
        let Some(route) = transaction.route_record(&route_id)? else {
            return Ok(None);
        };
        let accepted_protocols = serde_json::from_str(route.text(rf::ACCEPTED_PROTOCOLS)?)
            .map_err(|error| {
                StorageError::Codec(format!("route protocol list is invalid: {error}"))
            })?;
        let mut flattened = FlattenedTargets {
            retry_until_success: route.route_retry_until_success()?,
            ..FlattenedTargets::default()
        };
        let mut path = vec![route_id.clone()];
        flatten_route_targets(
            transaction,
            &route_id,
            client_protocol,
            &mut path,
            &mut flattened,
        )?;
        let weights = {
            let rows = transaction.route_targets(&route_id, MAX_ROUTE_TARGETS)?;
            let mut map = std::collections::HashMap::with_capacity(rows.len());
            for (_, record) in rows {
                let Ok(provider_id) = record.text(rtf::PROVIDER_ID) else {
                    continue;
                };
                let Ok(model) = record.text(rtf::MODEL) else {
                    continue;
                };
                let weight = record
                    .optional_integer(rtf::WEIGHT)?
                    .and_then(|value| u32::try_from(value).ok())
                    .filter(|value| *value > 0)
                    .unwrap_or(100);
                map.insert(format!("{provider_id}\u{0}{model}"), weight);
            }
            map
        };
        Ok(Some(StoredRoute {
            enabled: route.boolean(rf::ENABLED)?,
            route_id: route_id.clone(),
            strategy: route.text(rf::STRATEGY)?.to_owned(),
            weights,
            retry_until_success: flattened.retry_until_success,
            quota_rules: QuotaRules::from_record(&route)?,
            accepted_protocols,
            targets: flattened.targets,
            flatten_issue: flattened.issue,
        }))
    })
    .await
}

/// The target list accumulated while flattening, plus the first structural
/// problem found. Flattening stops at the first problem: the route is unroutable
/// either way and the partial list is never dispatched.
#[derive(Default)]
struct FlattenedTargets {
    targets: Vec<Target>,
    retry_until_success: bool,
    issue: Option<FlattenIssue>,
}

/// Appends the enabled provider targets of `route_id`, in stored order,
/// replacing each nested combo reference with that combo's targets.
///
/// `path` holds the combo ids currently being expanded, innermost last, which is
/// what detects a loop. Each combo in the path is entered once, so the recursion
/// depth is bounded by `MAX_COMBO_NESTING_DEPTH` and every scan is bounded by
/// `MAX_ROUTE_TARGETS`; a cycle therefore cannot recurse without end, and a
/// self-referencing combo is reported as a cycle.
fn flatten_route_targets(
    transaction: &ReadTxn<'_, '_>,
    route_id: &str,
    client_protocol: Protocol,
    path: &mut Vec<String>,
    out: &mut FlattenedTargets,
) -> Result<(), StorageError> {
    let records = transaction.route_targets(route_id, MAX_ROUTE_TARGETS + 1)?;
    if records.len() > MAX_ROUTE_TARGETS {
        // More stored rows than any combo may declare, including disabled ones.
        // Fail closed rather than routing a silently truncated list.
        out.issue = Some(FlattenIssue::TooManyTargets {
            expanded: records.len(),
        });
        return Ok(());
    }
    for (_, record) in records {
        if out.issue.is_some() {
            return Ok(());
        }
        if !record.boolean(rtf::ENABLED)? {
            continue;
        }
        let Some(combo_id) = record.optional_text(rtf::COMBO_ID)? else {
            out.targets.push(build_target(transaction, &record)?);
            out.check_expanded();
            continue;
        };
        let combo_id = combo_id.to_owned();
        if path.iter().any(|id| id == &combo_id) {
            out.issue = Some(FlattenIssue::Cycle { combo_id });
            return Ok(());
        }
        if path.len() > MAX_COMBO_NESTING_DEPTH {
            out.issue = Some(FlattenIssue::Depth { combo_id });
            return Ok(());
        }
        let Some(nested) = transaction.route_record(&combo_id)? else {
            out.issue = Some(FlattenIssue::Missing { combo_id });
            return Ok(());
        };
        if !nested.boolean(rf::ENABLED)? {
            tracing::warn!(
                combo = %combo_id,
                referenced_by = %route_id,
                "nested combo is disabled; skipping its targets"
            );
            continue;
        }
        let accepted: Vec<String> = serde_json::from_str(nested.text(rf::ACCEPTED_PROTOCOLS)?)
            .map_err(|error| {
                StorageError::Codec(format!("nested combo protocol list is invalid: {error}"))
            })?;
        if !accepted
            .iter()
            .any(|protocol| protocol == client_protocol.as_str())
        {
            tracing::warn!(
                combo = %combo_id,
                referenced_by = %route_id,
                protocol = client_protocol.as_str(),
                "nested combo does not accept this protocol; skipping its targets"
            );
            continue;
        }
        out.retry_until_success |= nested.route_retry_until_success()?;
        path.push(combo_id.clone());
        flatten_route_targets(transaction, &combo_id, client_protocol, path, out)?;
        path.pop();
    }
    Ok(())
}

impl FlattenedTargets {
    /// Records the first expansion that exceeds the request target cap.
    fn check_expanded(&mut self) {
        if self.targets.len() > MAX_ROUTE_TARGETS {
            self.issue = Some(FlattenIssue::TooManyTargets {
                expanded: self.targets.len(),
            });
        }
    }
}

/// Builds one provider target from its stored row.
fn build_target(transaction: &ReadTxn<'_, '_>, target: &Record) -> Result<Target, StorageError> {
    let protocol = target
        .optional_text(rtf::PROTOCOL)?
        .map(|value| {
            value.parse::<UpstreamProtocol>().map_err(|error| {
                StorageError::Invalid(format!("route target protocol is invalid: {error}"))
            })
        })
        .transpose()?;
    let provider_id = target.text(rtf::PROVIDER_ID)?.to_owned();
    let model = target.text(rtf::MODEL)?.to_owned();
    let (model_protocol, openrouter) =
        if let Some(model_record) = transaction.provider_model_record(&provider_id, &model)? {
            let model_protocol = model_record
                .optional_text(pmf::UPSTREAM_PROTOCOL)?
                .map(|value| {
                    value.parse::<UpstreamProtocol>().map_err(|error| {
                        StorageError::Invalid(format!(
                            "saved provider model protocol is invalid: {error}"
                        ))
                    })
                })
                .transpose()?;
            (
                model_protocol,
                OpenRouterRouting::from_record(&model_record)?,
            )
        } else {
            (None, None)
        };
    Ok(Target {
        provider_id,
        model,
        protocol,
        model_protocol,
        openrouter,
        enabled: target.boolean(rtf::ENABLED)?,
        effort: None,
    })
}
