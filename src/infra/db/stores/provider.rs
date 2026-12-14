//! Provider and API-key store traits implemented on both transaction views.
//! Split from stores along the provider domain boundary: identity, keys,
//! and the model catalog live here; routes live in super::route and the
//! gateway/admin access stores in super::access.

use crate::infra::db::providers::ensure_provider_not_deleting;
use crate::infra::storage::{ReadTxn, Record, StorageError, Table, WriteTxn};

/// Provider and API-key reads: identity, key rows, and listings.
pub trait ProviderReadStore {
    fn provider_record(&self, provider_id: &str) -> Result<Option<Record>, StorageError>;
    fn provider_api_key(&self, key_id: &str) -> Result<Option<Record>, StorageError>;
    fn provider_key_ids_by_identity(
        &self,
        provider_id: &str,
        identity: &str,
        limit: usize,
    ) -> Result<Vec<String>, StorageError>;
    fn provider_by_model_prefix(&self, prefix: &str) -> Result<Option<String>, StorageError>;
    fn provider_keys_after(
        &self,
        provider_id: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    fn provider_key_ids_created(
        &self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<String>, StorageError>;
    fn storage_format_version(&self) -> Result<Option<u32>, StorageError>;
    fn all_routes(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError>;
    fn all_providers(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError>;
    /// Bounded cursor scan over every provider row (combo picker paging).
    fn all_providers_after(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError>;
    fn all_route_targets(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError>;
    fn provider_ids_by_name_index(
        &self,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    fn provider_prefix_owner(&self, index_key: &str) -> Result<Option<String>, StorageError>;
    fn provider_first_key_id(
        &self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Option<String>, StorageError>;
    fn provider_key_ids_after(
        &self,
        provider_id: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    fn provider_model_record_by_key(
        &self,
        primary_key: &str,
    ) -> Result<Option<Record>, StorageError>;
    fn provider_availability_key(&self, index_key: &str) -> Result<Option<String>, StorageError>;
    fn provider_key_ids_by_identity_prefix(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
}

/// Provider model-catalog reads: per-model rows and bounded name scans.
pub trait ProviderModelStore: ProviderReadStore {
    fn provider_model_record(
        &self,
        provider_id: &str,
        model: &str,
    ) -> Result<Option<Record>, StorageError>;
    fn provider_model_by_name(
        &self,
        provider_id: &str,
        model: &str,
    ) -> Result<Option<String>, StorageError>;
    fn all_provider_models(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError>;
    /// Bounded scan of one provider's model-name index (workspace picker).
    fn provider_model_names(
        &self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    /// Bounded cursor scan of one provider's model-name index (paged lists).
    fn provider_model_names_after(
        &self,
        provider_id: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
}

/// Combined provider read view kept for existing call sites: the two slice
/// traits above stay the narrow interfaces, this supertrait adds nothing.
pub trait ProviderStore: ProviderModelStore {}

impl<T: ProviderModelStore> ProviderStore for T {}

/// Provider and API-key row writes (identity edits and key lifecycle).
pub trait ProviderKeyStoreMut: ProviderStore {
    fn put_provider_api_key(&mut self, key_id: &str, record: &Record) -> Result<(), StorageError>;
    fn delete_provider_api_key_from_index(&mut self, index_key: &str)
    -> Result<bool, StorageError>;
    fn put_provider_api_key_index(
        &mut self,
        kind_available: bool,
        provider_id: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn delete_provider_api_key_availability(
        &mut self,
        provider_id: &str,
        key_id: &str,
    ) -> Result<bool, StorageError>;
    fn put_provider_api_key_created_index(
        &mut self,
        provider_id: &str,
        position: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn delete_provider_api_key_by_index_key(
        &mut self,
        table_kind: u8,
        index_key: &str,
    ) -> Result<bool, StorageError>;
    fn put_provider_api_key_identity_index(
        &mut self,
        provider_id: &str,
        identity: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn put_provider_api_key_if_absent(
        &mut self,
        key_id: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
    fn put_provider_api_key_index_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn put_provider_api_key_created_index_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn put_provider_api_key_availability_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn put_provider_api_key_identity_index_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn delete_provider_api_key_row(&mut self, key_id: &str) -> Result<bool, StorageError>;
    fn delete_provider_api_key_created_at(&mut self, index_key: &str)
    -> Result<bool, StorageError>;
    fn delete_provider_usage_meters(&mut self, key_id: &str) -> Result<(), StorageError>;
    fn put_provider_api_key_availability_by_key(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn put_provider_api_key_index_by_key(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
}

/// Provider row and model-catalog writes (create/update and model sync).
pub trait ProviderStoreMut: ProviderKeyStoreMut {
    fn put_provider(&mut self, provider_id: &str, record: &Record) -> Result<(), StorageError>;
    fn put_provider_if_absent(
        &mut self,
        provider_id: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
    fn put_provider_name_index_if_absent(
        &mut self,
        index_key: &str,
        provider_id: &str,
    ) -> Result<(), StorageError>;
    fn put_provider_prefix_index_if_absent(
        &mut self,
        index_key: &str,
        provider_id: &str,
    ) -> Result<(), StorageError>;
    fn put_provider_prefix_index(
        &mut self,
        index_key: &str,
        provider_id: &str,
    ) -> Result<(), StorageError>;
    fn delete_provider_name_index(&mut self, index_key: &str) -> Result<bool, StorageError>;
    fn delete_provider_prefix_index(&mut self, index_key: &str) -> Result<bool, StorageError>;
    fn put_provider_model(
        &mut self,
        provider_id: &str,
        model: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
    fn put_provider_model_index(
        &mut self,
        provider_id: &str,
        model: &str,
    ) -> Result<(), StorageError>;
    fn put_provider_name_index(
        &mut self,
        index_key: &str,
        provider_id: &str,
    ) -> Result<(), StorageError>;
    fn put_provider_name_index_if_absent_for_id(
        &mut self,
        index_key: &str,
        provider_id: &str,
    ) -> Result<(), StorageError>;
    fn delete_provider_model_by_key(&mut self, primary_key: &str) -> Result<bool, StorageError>;
    fn delete_provider_model_index_by_key(&mut self, index_key: &str)
    -> Result<bool, StorageError>;
    fn put_provider_model_by_key(
        &mut self,
        primary_key: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
    fn put_provider_model_index_by_key(
        &mut self,
        index_key: &str,
        model: &str,
    ) -> Result<(), StorageError>;
    fn put_provider_record_by_key(
        &mut self,
        provider_id: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
}

macro_rules! provider_read_extra {
    () => {
        fn provider_by_model_prefix(&self, prefix: &str) -> Result<Option<String>, StorageError> {
            let key = crate::infra::db::providers::provider_prefix_index_key(prefix)?;
            self.get::<String>(Table::Indexes, &key)
        }
        fn provider_keys_after(
            &self,
            provider_id: &str,
            after: Option<&str>,
            limit: usize,
        ) -> Result<Vec<(String, String)>, StorageError> {
            let prefix = crate::infra::db::keys::provider_api_key_created_prefix(provider_id)?;
            self.scan_prefix_after::<String>(
                Table::ProviderApiKeyCreatedIndex,
                &prefix,
                after,
                limit,
            )
        }
        fn provider_key_ids_created(
            &self,
            provider_id: &str,
            limit: usize,
        ) -> Result<Vec<String>, StorageError> {
            let prefix = crate::infra::db::keys::provider_api_key_created_prefix(provider_id)?;
            Ok(self
                .scan_prefix::<String>(Table::ProviderApiKeyCreatedIndex, &prefix, limit)?
                .into_iter()
                .map(|(_, v)| v)
                .collect())
        }
        fn storage_format_version(&self) -> Result<Option<u32>, StorageError> {
            self.get::<u32>(Table::Meta, "storage_format_version")
        }
        fn all_routes(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError> {
            self.scan_prefix::<Record>(Table::Routes, "", limit)
        }
        fn all_providers(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError> {
            self.scan_prefix::<Record>(Table::Providers, "", limit)
        }
        fn all_providers_after(
            &self,
            after: Option<&str>,
            limit: usize,
        ) -> Result<Vec<(String, Record)>, StorageError> {
            self.scan_prefix_after::<Record>(Table::Providers, "", after, limit)
        }
        fn all_route_targets(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError> {
            self.scan_prefix::<Record>(Table::RouteTargets, "", limit)
        }
        fn provider_ids_by_name_index(
            &self,
            limit: usize,
        ) -> Result<Vec<(String, String)>, StorageError> {
            self.scan_prefix::<String>(Table::ProviderNameIndex, "", limit)
        }
        fn provider_prefix_owner(&self, index_key: &str) -> Result<Option<String>, StorageError> {
            self.get::<String>(Table::Indexes, index_key)
        }
        fn provider_first_key_id(
            &self,
            provider_id: &str,
            limit: usize,
        ) -> Result<Option<String>, StorageError> {
            let prefix = crate::infra::db::keys::provider_api_key_created_prefix(provider_id)?;
            Ok(self
                .scan_prefix::<String>(Table::ProviderApiKeyCreatedIndex, &prefix, limit)?
                .into_iter()
                .next()
                .map(|(_, v)| v))
        }
        fn provider_key_ids_after(
            &self,
            provider_id: &str,
            after: Option<&str>,
            limit: usize,
        ) -> Result<Vec<(String, String)>, StorageError> {
            let prefix = crate::infra::db::keys::provider_api_key_created_prefix(provider_id)?;
            self.scan_prefix_after::<String>(
                Table::ProviderApiKeyCreatedIndex,
                &prefix,
                after,
                limit,
            )
        }
        fn provider_model_record_by_key(
            &self,
            primary_key: &str,
        ) -> Result<Option<Record>, StorageError> {
            self.get::<Record>(Table::ProviderModels, primary_key)
        }
        fn provider_availability_key(
            &self,
            index_key: &str,
        ) -> Result<Option<String>, StorageError> {
            self.get::<String>(Table::ProviderApiKeyAvailabilityIndex, index_key)
        }
        fn provider_key_ids_by_identity_prefix(
            &self,
            prefix: &str,
            after: Option<&str>,
            limit: usize,
        ) -> Result<Vec<(String, String)>, StorageError> {
            self.scan_prefix_after::<String>(Table::ProviderApiKeyIndex, prefix, after, limit)
        }
    };
}

macro_rules! provider_model_extra {
    () => {
        fn provider_model_by_name(
            &self,
            provider_id: &str,
            model: &str,
        ) -> Result<Option<String>, StorageError> {
            let key = crate::infra::db::keys::provider_model_index_key(provider_id, model)?;
            self.get::<String>(Table::ProviderModelIndex, &key)
        }
        fn all_provider_models(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError> {
            self.scan_prefix::<Record>(Table::ProviderModels, "", limit)
        }
        fn provider_model_names(
            &self,
            provider_id: &str,
            limit: usize,
        ) -> Result<Vec<(String, String)>, StorageError> {
            let prefix = crate::infra::db::keys::provider_model_index_prefix(provider_id)?;
            self.scan_prefix::<String>(Table::ProviderModelIndex, &prefix, limit)
        }
        fn provider_model_names_after(
            &self,
            provider_id: &str,
            after: Option<&str>,
            limit: usize,
        ) -> Result<Vec<(String, String)>, StorageError> {
            let prefix = crate::infra::db::keys::provider_model_index_prefix(provider_id)?;
            self.scan_prefix_after::<String>(Table::ProviderModelIndex, &prefix, after, limit)
        }
    };
}

impl ProviderReadStore for ReadTxn<'_, '_> {
    fn provider_record(&self, provider_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::Providers, provider_id)
    }
    fn provider_api_key(&self, key_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::ProviderApiKeys, key_id)
    }
    fn provider_key_ids_by_identity(
        &self,
        provider_id: &str,
        identity: &str,
        limit: usize,
    ) -> Result<Vec<String>, StorageError> {
        let prefix =
            crate::infra::db::keys::provider_api_key_identity_index_prefix(provider_id, identity)?;
        Ok(self
            .scan_prefix::<String>(Table::ProviderApiKeyIndex, &prefix, limit)?
            .into_iter()
            .map(|(_, v)| v)
            .collect())
    }
    provider_read_extra!();
}
impl ProviderReadStore for WriteTxn<'_, '_> {
    fn provider_record(&self, provider_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::Providers, provider_id)
    }
    fn provider_api_key(&self, key_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::ProviderApiKeys, key_id)
    }
    fn provider_key_ids_by_identity(
        &self,
        provider_id: &str,
        identity: &str,
        limit: usize,
    ) -> Result<Vec<String>, StorageError> {
        let prefix =
            crate::infra::db::keys::provider_api_key_identity_index_prefix(provider_id, identity)?;
        Ok(self
            .scan_prefix::<String>(Table::ProviderApiKeyIndex, &prefix, limit)?
            .into_iter()
            .map(|(_, v)| v)
            .collect())
    }
    provider_read_extra!();
}
impl ProviderModelStore for ReadTxn<'_, '_> {
    fn provider_model_record(
        &self,
        provider_id: &str,
        model: &str,
    ) -> Result<Option<Record>, StorageError> {
        let key = crate::infra::db::keys::provider_model_key(provider_id, model)?;
        self.get::<Record>(Table::ProviderModels, &key)
    }
    provider_model_extra!();
}
impl ProviderModelStore for WriteTxn<'_, '_> {
    fn provider_model_record(
        &self,
        provider_id: &str,
        model: &str,
    ) -> Result<Option<Record>, StorageError> {
        let key = crate::infra::db::keys::provider_model_key(provider_id, model)?;
        self.get::<Record>(Table::ProviderModels, &key)
    }
    provider_model_extra!();
}
impl ProviderKeyStoreMut for WriteTxn<'_, '_> {
    fn put_provider_api_key(&mut self, key_id: &str, record: &Record) -> Result<(), StorageError> {
        self.put(Table::ProviderApiKeys, key_id, record)
    }
    fn delete_provider_api_key_from_index(
        &mut self,
        index_key: &str,
    ) -> Result<bool, StorageError> {
        self.delete(Table::ProviderApiKeyIndex, index_key)
    }
    fn put_provider_api_key_index(
        &mut self,
        kind_available: bool,
        provider_id: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        let table = if kind_available {
            Table::ProviderApiKeyAvailabilityIndex
        } else {
            Table::ProviderApiKeyIndex
        };
        let key = crate::infra::db::keys::provider_api_key_index_key(
            provider_id,
            key_id,
            kind_available,
        )?;
        self.put(table, &key, &key_id.to_owned())
    }
    fn delete_provider_api_key_availability(
        &mut self,
        provider_id: &str,
        key_id: &str,
    ) -> Result<bool, StorageError> {
        let key = crate::infra::db::keys::provider_api_key_index_key(provider_id, key_id, true)?;
        self.delete(Table::ProviderApiKeyAvailabilityIndex, &key)
    }
    fn put_provider_api_key_created_index(
        &mut self,
        provider_id: &str,
        position: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        let key = crate::infra::db::keys::provider_api_key_order_key(provider_id, position)?;
        self.put(Table::ProviderApiKeyCreatedIndex, &key, &key_id.to_owned())
    }
    fn delete_provider_api_key_by_index_key(
        &mut self,
        table_kind: u8,
        index_key: &str,
    ) -> Result<bool, StorageError> {
        let table = match table_kind {
            0 => Table::ProviderApiKeyIndex,
            1 => Table::ProviderApiKeyCreatedIndex,
            _ => Table::ProviderApiKeyAvailabilityIndex,
        };
        self.delete(table, index_key)
    }
    fn put_provider_api_key_identity_index(
        &mut self,
        provider_id: &str,
        identity: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        let key = crate::infra::db::keys::provider_api_key_identity_index_key(
            provider_id,
            identity,
            key_id,
        )?;
        self.put(Table::ProviderApiKeyIndex, &key, &key_id.to_owned())
    }
    fn put_provider_api_key_if_absent(
        &mut self,
        key_id: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::ProviderApiKeys, key_id, record)
    }
    fn put_provider_api_key_index_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::ProviderApiKeyIndex, index_key, &key_id.to_owned())
    }
    fn put_provider_api_key_created_index_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(
            Table::ProviderApiKeyCreatedIndex,
            index_key,
            &key_id.to_owned(),
        )
    }
    fn put_provider_api_key_availability_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(
            Table::ProviderApiKeyAvailabilityIndex,
            index_key,
            &key_id.to_owned(),
        )
    }
    fn put_provider_api_key_identity_index_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::ProviderApiKeyIndex, index_key, &key_id.to_owned())
    }
    fn delete_provider_api_key_row(&mut self, key_id: &str) -> Result<bool, StorageError> {
        self.delete(Table::ProviderApiKeys, key_id)
    }
    fn delete_provider_api_key_created_at(
        &mut self,
        index_key: &str,
    ) -> Result<bool, StorageError> {
        self.delete(Table::ProviderApiKeyCreatedIndex, index_key)
    }
    fn delete_provider_usage_meters(&mut self, key_id: &str) -> Result<(), StorageError> {
        self.delete_prefix(Table::ProviderUsageMeters, &format!("{key_id}/"))
            .map(|_| ())
    }
    fn put_provider_api_key_availability_by_key(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        self.put(
            Table::ProviderApiKeyAvailabilityIndex,
            index_key,
            &key_id.to_owned(),
        )
    }
    fn put_provider_api_key_index_by_key(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        self.put(Table::ProviderApiKeyIndex, index_key, &key_id.to_owned())
    }
}
impl ProviderStoreMut for WriteTxn<'_, '_> {
    fn put_provider(&mut self, provider_id: &str, record: &Record) -> Result<(), StorageError> {
        self.put(Table::Providers, provider_id, record)
    }
    fn put_provider_if_absent(
        &mut self,
        provider_id: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::Providers, provider_id, record)
    }
    fn put_provider_name_index_if_absent(
        &mut self,
        index_key: &str,
        provider_id: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::ProviderNameIndex, index_key, &provider_id.to_owned())
    }
    fn put_provider_prefix_index_if_absent(
        &mut self,
        index_key: &str,
        provider_id: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::Indexes, index_key, &provider_id.to_owned())
    }
    fn put_provider_prefix_index(
        &mut self,
        index_key: &str,
        provider_id: &str,
    ) -> Result<(), StorageError> {
        self.put(Table::Indexes, index_key, &provider_id.to_owned())
    }
    fn delete_provider_name_index(&mut self, index_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::ProviderNameIndex, index_key)
    }
    fn delete_provider_prefix_index(&mut self, index_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::Indexes, index_key)
    }
    fn put_provider_model(
        &mut self,
        provider_id: &str,
        model: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        let key = crate::infra::db::keys::provider_model_key(provider_id, model)?;
        self.put(Table::ProviderModels, &key, record)
    }
    fn put_provider_model_index(
        &mut self,
        provider_id: &str,
        model: &str,
    ) -> Result<(), StorageError> {
        let key = crate::infra::db::keys::provider_model_index_key(provider_id, model)?;
        self.put(Table::ProviderModelIndex, &key, &model.to_owned())
    }
    fn put_provider_name_index(
        &mut self,
        index_key: &str,
        provider_id: &str,
    ) -> Result<(), StorageError> {
        self.put(Table::ProviderNameIndex, index_key, &provider_id.to_owned())
    }
    fn put_provider_name_index_if_absent_for_id(
        &mut self,
        index_key: &str,
        provider_id: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::ProviderNameIndex, index_key, &provider_id.to_owned())
    }
    fn delete_provider_model_by_key(&mut self, primary_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::ProviderModels, primary_key)
    }
    fn delete_provider_model_index_by_key(
        &mut self,
        index_key: &str,
    ) -> Result<bool, StorageError> {
        self.delete(Table::ProviderModelIndex, index_key)
    }
    fn put_provider_model_by_key(
        &mut self,
        primary_key: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        self.put(Table::ProviderModels, primary_key, record)
    }
    fn put_provider_model_index_by_key(
        &mut self,
        index_key: &str,
        model: &str,
    ) -> Result<(), StorageError> {
        self.put(Table::ProviderModelIndex, index_key, &model.to_owned())
    }
    fn put_provider_record_by_key(
        &mut self,
        provider_id: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        self.put(Table::Providers, provider_id, record)
    }
}

/// Shared guard used by adapters: provider must exist and not be deleting.
pub fn ensure_provider_bindable(
    store: &impl ProviderStore,
    provider_id: &str,
) -> Result<Record, StorageError> {
    let provider = store
        .provider_record(provider_id)?
        .ok_or(StorageError::NotFound)?;
    ensure_provider_not_deleting(&provider)?;
    Ok(provider)
}
