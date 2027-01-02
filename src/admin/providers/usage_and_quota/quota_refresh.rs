//! Background refresh of provider usage: providers a `highest_quota` combo can
//! route to, and periodically every provider that reports usage.
//! A round reads stored rows and calls the same usage readers as the admin
//! endpoint, so fresh cache entries are reused and only stale keys hit upstream.

use super::super::usage::{account_view_for_key, read_provider_key_page, usage_key_from_row};
use crate::infra::db::route_plan::QuotaRules;
use crate::infra::db::stores::{ProviderReadStore, RouteStore};
use crate::infra::storage::StorageError;
use crate::provider_adapters;
use crate::state::{AdminRuntime, AppState, GatewayGates};
use axum::extract::FromRef;
use std::{collections::BTreeSet, time::Duration};
use tokio::time::{Instant, MissedTickBehavior, interval_at};

/// Matches the usage cache's freshness window, so each round refreshes what
/// the router would otherwise treat as stale.
const REFRESH_INTERVAL: Duration = Duration::from_secs(5 * 60);
const MAX_ROUTES_SCANNED: usize = 512;
const MAX_TARGETS_PER_ROUTE: usize = 64;
const MAX_PROVIDERS_PER_ROUND: usize = 8;
const MAX_KEYS_PER_PROVIDER_PER_ROUND: usize = 16;
/// Every third round also reads the providers no combo routes by quota, so
/// their history has one reading per 15-minute bucket.
const HISTORY_ROUND_EVERY: usize = 3;
const MAX_PROVIDERS_SCANNED: usize = 512;

pub(crate) async fn quota_refresh_loop(state: AppState) {
    let admin = <AdminRuntime as FromRef<AppState>>::from_ref(&state);
    let gates = <GatewayGates as FromRef<AppState>>::from_ref(&state);
    let mut shutdown = state.shutdown_receiver();
    let mut ticker = interval_at(Instant::now() + REFRESH_INTERVAL, REFRESH_INTERVAL);
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut round: usize = 0;
    loop {
        if *shutdown.borrow() {
            return;
        }
        tokio::select! {
            _ = ticker.tick() => {
                round = round.wrapping_add(1);
                if let Err(error) = refresh_round(&admin, &gates, round).await {
                    tracing::warn!(%error, "provider quota refresh round skipped");
                }
            }
            changed = shutdown.changed() => {
                if changed.is_err() || *shutdown.borrow() {
                    return;
                }
            }
        }
    }
}

async fn refresh_round(
    admin: &AdminRuntime,
    gates: &GatewayGates,
    round: usize,
) -> Result<(), StorageError> {
    let history_round = round.is_multiple_of(HISTORY_ROUND_EVERY);
    let provider_ids = if history_round {
        usage_provider_ids(admin).await?
    } else {
        quota_routed_provider_ids(admin).await?
    };
    if provider_ids.is_empty() {
        return Ok(());
    }
    // Rotate the window so every routed provider is visited when there are
    // more than one round's worth of them.
    let batch_size = MAX_PROVIDERS_PER_ROUND.min(provider_ids.len());
    let start = round.wrapping_mul(batch_size) % provider_ids.len();
    for provider_id in provider_ids.iter().cycle().skip(start).take(batch_size) {
        refresh_provider(admin, gates, provider_id).await;
    }
    Ok(())
}

/// Enabled providers whose upstream reports usage, in stable order.
async fn usage_provider_ids(admin: &AdminRuntime) -> Result<Vec<String>, StorageError> {
    admin
        .db
        .read(|transaction| {
            let mut providers = BTreeSet::new();
            for (provider_id, provider) in transaction.all_providers(MAX_PROVIDERS_SCANNED)? {
                if provider.boolean("enabled")?
                    && provider_adapters::capabilities(provider.text("adapter_id")?).is_some_and(
                        |capabilities| capabilities.usage_limits || capabilities.api_key_usage,
                    )
                {
                    providers.insert(provider_id);
                }
            }
            Ok(providers.into_iter().collect())
        })
        .await
}

/// Providers targeted by a combo that routes on quota, in stable order.
async fn quota_routed_provider_ids(admin: &AdminRuntime) -> Result<Vec<String>, StorageError> {
    admin
        .db
        .read(|transaction| {
            let mut providers = BTreeSet::new();
            for (route_id, route) in transaction.all_routes(MAX_ROUTES_SCANNED)? {
                if route.text("strategy")? != "highest_quota"
                    && !QuotaRules::from_record(&route)?.active()
                {
                    continue;
                }
                for (_, target) in transaction.route_targets(&route_id, MAX_TARGETS_PER_ROUTE)? {
                    if let Some(provider_id) = target.optional_text("provider_id")? {
                        providers.insert(provider_id.to_owned());
                    }
                }
            }
            Ok(providers.into_iter().collect())
        })
        .await
}

async fn refresh_provider(admin: &AdminRuntime, gates: &GatewayGates, provider_id: &str) {
    let page =
        match read_provider_key_page(admin, provider_id, None, MAX_KEYS_PER_PROVIDER_PER_ROUND)
            .await
        {
            Ok(Some(page)) => page,
            Ok(None) => return,
            Err(_) => {
                tracing::warn!(
                    provider = provider_id,
                    "quota refresh could not read provider keys"
                );
                return;
            }
        };
    let Some(capabilities) = provider_adapters::capabilities(&page.adapter_id) else {
        return;
    };
    if !(capabilities.usage_limits || capabilities.api_key_usage || capabilities.local_usage_meter)
    {
        return;
    }
    let supports_api_key_usage = capabilities.api_key_usage;
    for row in &page.rows {
        let key =
            match usage_key_from_row(provider_id, &page.adapter_id, supports_api_key_usage, row) {
                Ok(key) => key,
                Err(_) => {
                    tracing::warn!(
                        provider = provider_id,
                        "quota refresh skipped an unreadable key row"
                    );
                    continue;
                }
            };
        // Sequential on purpose: one round never fans usage requests out across
        // keys or providers at once.
        account_view_for_key(
            admin,
            gates,
            &page.adapter_id,
            &page.base_url,
            supports_api_key_usage,
            key,
            false,
        )
        .await;
    }
}
