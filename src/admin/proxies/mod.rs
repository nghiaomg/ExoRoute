//! Admin API for egress proxies.
//!
//! A proxy is a named, ordered list of endpoints the gateway may route an
//! upstream provider request through. Endpoints are either proxy servers (with
//! optional credentials) or embedded references to another proxy, which is how
//! one proxy groups several others. Providers bind a proxy by id.

use super::*;
use crate::config::MAX_PROXY_ENDPOINTS;
use crate::infra::db::proxies::{ProxyRecordStore, ProxyStoreMut};
use crate::infra::storage::{Field, Record, StorageError, Table};

type ProxyApiResult<T> = Result<T, (StatusCode, Json<Value>)>;

mod backup;
mod binding;
mod bulk;
mod check;
mod delete;
mod gateway;
mod input;
mod list;
mod references;
mod storage;
mod validation;
mod write;

pub(crate) use backup::validate_backup_proxy_entries;
pub(super) use binding::ensure_proxy_not_deleting;
pub(crate) use binding::{
    ensure_proxy_bindable, ensure_proxy_bindable_write, set_provider_proxy_binding,
};
use bulk::BulkProxyValidationStore;
pub(crate) use check::check_proxy;
pub(super) use delete::delete_proxy;
pub(crate) use gateway::{ProxyEndpointGroup, load_proxy_endpoint_configs};
pub(super) use input::{
    BulkProxyInput, ProxyEndpointInput, ProxyInput, ProxyLastCheck, ProxyOptionsQuery, ProxyView,
};
pub(super) use list::{list_proxies, list_proxy_options, proxy_traffic_stats};
use references::{
    PendingProxy, ProxyReferences, ensure_reference_graph, referencing_proxy_names,
    validate_proxy_references,
};
pub(crate) use references::{ProxyNode, ProxyStore, validate_stored_proxy_graph};
pub(crate) use storage::{
    proxy_endpoint_key_components, proxy_endpoint_ref_index_key, proxy_name_index_key,
};
use storage::{proxy_endpoint_records, proxy_record, save_proxy};
pub(crate) use validation::normalize_proxy_url;
use validation::{apply_path_id_for_update, validate_proxy};
pub(super) use write::{bulk_create_proxies, create_proxy, update_proxy};

/// Sanity bound for endpoint scans. The declared bound is
/// `crate::config::MAX_PROXY_ENDPOINTS`; this page size only bounds one read.
pub(super) const MAX_PROXY_ENDPOINTS_PAGE: usize = 4096;
/// How many delete blockers are named in a 409 message.
pub(super) const MAX_DELETE_BLOCKERS_NAMED: usize = 5;
const MAX_BULK_PROXIES: usize = 200;
const PROXY_OPTIONS_PAGE_SIZE: usize = 200;
const MAX_PROXY_OPTIONS_SCAN: usize = 50_000;

#[cfg(test)]
#[path = "tests.rs"]
mod tests;
