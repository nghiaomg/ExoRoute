use super::*;
use crate::config::MAX_ROUTE_TARGETS;
use crate::infra::db::stores::{ProviderReadStore, RouteStore, RouteStoreMut};
#[cfg(test)]
use crate::infra::storage::Table;
use crate::infra::storage::{Field, Record, StorageError};

mod delete;
mod input;
mod list;
mod preview;
mod references;
mod write;
pub(super) use preview::preview_combo;
mod storage;
mod validation;

use references::{
    MAX_DELETE_BLOCKERS_NAMED, PendingCombo, ensure_reference_graph, referencing_combo_names,
    validate_combo_references,
};
pub(super) use storage::route_name_index_key;
#[cfg(test)]
pub(super) use storage::route_target_combo_index_key;
pub(super) use storage::route_target_key;
#[cfg(test)]
pub(super) use storage::route_target_provider_index_key;

pub(super) use delete::delete_combo;
pub(super) use input::{
    ComboBatchImportInput, ComboEnabledInput, ComboInput, ComboListQuery,
    ComboProviderOptionsQuery, ComboTargetInput,
};
use input::{ComboProviderOption, ComboView};
pub(super) use list::{list_combos, list_provider_options};
pub(crate) use references::{ComboNode, ComboReferences, ComboStore, validate_stored_graph};
use storage::{route_record, route_target_records, save_combo};
pub(crate) use validation::valid_description;
use validation::{apply_path_id_for_update, validate_combo, validate_saved_combo_models};
pub(super) use write::{create_combo, import_combos, update_combo, update_combo_enabled};

pub(crate) const MAX_COMBO_DESCRIPTION_LENGTH: usize = 200;

/// Page/scan bound for combo and route-target reads. This is a sanity limit on
/// how much is read at once, not the number of targets a combo may declare;
/// that cap is `crate::config::MAX_ROUTE_TARGETS`, shared with the gateway.
pub(super) const MAX_ROUTE_TARGETS_PAGE: usize = 10_000;
pub(super) const MAX_ROUTE_ID_BYTES: usize = 128;
const MAX_PROVIDER_ID_BYTES: usize = 128;
const MAX_MODEL_BYTES: usize = 256;
const COMBO_PROVIDER_OPTIONS_PAGE_SIZE: usize = 200;
const MAX_COMBO_PROVIDER_CURSOR_BYTES: usize = 256;
const ROUTE_NAME_INDEX_PREFIX: &str = "name/";

#[cfg(test)]
mod tests;
