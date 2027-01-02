use super::*;

pub(crate) mod catalog;
pub(crate) mod key_management;
pub(crate) mod management;
pub(crate) mod usage_and_quota;

pub(crate) use catalog::models_import;
pub(crate) use catalog::models_list;
pub(crate) use catalog::models_manual;
pub(crate) use catalog::models_quota;
pub(crate) use catalog::models_routing;
pub(crate) use catalog::models_store;
pub(crate) use catalog::openrouter_routing;
pub(crate) use key_management::custom_headers;
pub(crate) use key_management::key_probe;
pub(crate) use key_management::keys;
pub(crate) use key_management::probes;
pub(crate) use management::crud_create;
pub(crate) use management::crud_update;
pub(crate) use management::deletion;
pub(crate) use management::lifecycle;
pub(crate) use management::provider_view;
pub(crate) use usage_and_quota::budgets;
pub(crate) use usage_and_quota::overview;
pub(crate) use usage_and_quota::quota_overview;
pub(crate) use usage_and_quota::quota_refresh;
#[cfg(test)]
mod tests;
pub(crate) use key_management::validation;
pub(crate) use usage_and_quota::usage;
pub(crate) use usage_and_quota::usage_fetch;

const MAX_PROVIDER_KEYS_PER_REQUEST: usize = 8;
const MAX_PROVIDER_KEY_BYTES: usize = 4096;
const MAX_PROVIDER_NAME_BYTES: usize = 256;
const MAX_PROVIDER_ID_BYTES: usize = 256;
const MAX_PROVIDER_URL_BYTES: usize = 2048;
const MAX_PROVIDER_LOGO_URL_BYTES: usize = 2048;
const DEFAULT_PROVIDER_KEY_PAGE_SIZE: usize = 50;
const MAX_PROVIDER_KEY_PAGE_SIZE: usize = 50;
const DEFAULT_PROVIDER_MODEL_PAGE_SIZE: usize = 50;
const MAX_PROVIDER_MODEL_PAGE_SIZE: usize = 50;
const MAX_PROVIDER_MODELS: usize = 10_000;
const MAX_PROVIDER_MODEL_SEARCH_BYTES: usize = 256;
const MAX_PROVIDER_SCAN_ROWS: usize = 100_000;
const PROVIDER_DELETE_BATCH_SIZE: usize = 64;
const PROVIDER_DELETE_RECOVERY_INTERVAL: Duration = Duration::from_secs(60);
const PROVIDER_DELETE_RETRY_INTERVAL: Duration = Duration::from_secs(5);
pub(crate) use crate::infra::db::providers::DEFAULT_LOCAL_RPM_TARGET;
const MAX_PROVIDER_CUSTOM_HEADER_NAME_BYTES: usize = 128;
const MAX_PROVIDER_CUSTOM_HEADER_VALUE_BYTES: usize = 4096;
const MAX_PROVIDER_CUSTOM_HEADERS_BYTES: usize = 256 * 1024;

#[cfg(test)]
pub(crate) use crate::infra::db::providers::KEY_STRATEGY_ROUND_ROBIN;
#[cfg(test)]
pub(crate) use crate::infra::db::providers::provider_deletion_index_key;
pub(crate) use crate::infra::db::providers::stored_custom_headers;
pub(crate) use crate::infra::db::providers::{
    ProviderApiKeyRecordData, provider_api_key_identity_index_key, provider_api_key_index_keys,
    provider_api_key_order_position, provider_api_key_record, store_provider_api_key,
};
pub(crate) use crate::infra::db::providers::{
    ProviderDeletionPhase, ensure_provider_not_deleting, provider_is_deleting,
    provider_model_prefix_value, provider_name_index_key, provider_prefix_index_key,
    validate_provider_deletion_state,
};
pub(crate) use budgets::update_provider_usage_budget;
pub(crate) use crud_create::create_provider;
pub(crate) use crud_update::{
    update_provider, update_provider_key_strategy, update_provider_thinking_settings,
};
pub(crate) use custom_headers::validate_custom_header_entries;
pub(crate) use deletion::{
    delete_provider, provider_deletion_recovery_worker, retire_unregistered_provider_adapters,
};
pub(crate) use key_probe::test_provider_key;
pub(crate) use keys::{
    add_provider_key_with_id, create_provider_key, delete_provider_key, list_provider_keys,
    swap_provider_key_order, update_provider_key,
};
pub(crate) use lifecycle::{ProviderRecordData, provider_record};
pub(crate) use models_import::import_provider_models;
pub(crate) use models_list::{list_provider_models, search_provider_models};
#[cfg(test)]
pub(crate) use models_list::{parse_provider_model_page, provider_models_url};
pub(crate) use models_manual::{add_manual_provider_model, delete_provider_model};
pub(crate) use models_quota::{provider_quota, update_provider_quota_target};
pub(crate) use models_routing::{list_provider_model_routing, update_provider_model_routing};
pub(crate) use openrouter_routing::update_openrouter_routing;
pub(crate) use overview::{
    list_providers, notify_enabled_provider_count_changed, refresh_enabled_provider_count,
    upstream_events,
};
pub(crate) use probes::test_provider_credential;
pub(crate) use provider_view::ProviderInput;
pub(crate) use quota_overview::provider_quota_overview;
pub(crate) use quota_refresh::quota_refresh_loop;
// The gateway reads the stored key strategy while decoding a provider record.
#[cfg(test)]
pub(crate) use crate::infra::db::providers::normalized_provider_model_prefix;
pub(crate) use crate::infra::db::providers::normalized_provider_model_prefix_for_adapter;
pub(crate) use crate::infra::db::providers::stored_thinking_settings;
pub(crate) use crate::infra::db::providers::{DEFAULT_KEY_STRATEGY, stored_key_strategy};
pub(crate) use usage::{
    provider_key_quota_history, provider_key_usage, provider_usage, refresh_provider_key_usage,
    refresh_provider_usage,
};
#[cfg(test)]
pub(crate) use validation::validate_provider;
