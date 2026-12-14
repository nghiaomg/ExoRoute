//! Provider-deletion child/index cleanup (durable phase machine steps).
//! Split from `stores` along the deletion lifecycle boundary: the phased
//! cleanup deletes provider-owned rows in bounded windows, so these
//! operations stay out of the everyday provider read/write trait.

use crate::infra::db::providers::provider_deletion_index_key;
use crate::infra::db::stores::ProviderKeyStoreMut;
use crate::infra::storage::{ReadTxn, Record, StorageError, Table, WriteTxn};

/// Provider identity tombstone: the deletion index and the provider counter.
/// Only the mark/finish steps of the phase machine touch these rows.
pub trait ProviderDeletionIdentityStore {
    fn delete_provider_row(&mut self, provider_id: &str) -> Result<bool, StorageError>;
    fn put_provider_deletion_index(&mut self, provider_id: &str) -> Result<(), StorageError>;
    fn delete_provider_deletion_index(&mut self, provider_id: &str) -> Result<bool, StorageError>;
    fn decrement_provider_count(&mut self) -> Result<(), StorageError>;
}

/// API-key child rows and indexes drained by the ApiKeys phases.
pub trait ProviderDeletionApiKeyStore {
    fn provider_api_key_rows_window(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    fn delete_provider_api_key_row(&mut self, key_id: &str) -> Result<bool, StorageError>;
    fn delete_provider_api_key_created_row(
        &mut self,
        index_key: &str,
    ) -> Result<bool, StorageError>;
    fn delete_provider_api_key_index_row(&mut self, index_key: &str) -> Result<bool, StorageError>;
    fn delete_provider_api_key_availability_row(
        &mut self,
        index_key: &str,
    ) -> Result<bool, StorageError>;
    fn delete_provider_usage_meters_prefix(&mut self, key_id: &str) -> Result<(), StorageError>;
    fn provider_api_key_availability_rows_window(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    fn provider_api_key_created_rows_window(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
}

/// Model rows and indexes drained by the Models phases.
pub trait ProviderDeletionModelStore {
    fn provider_model_rows_page(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError>;
    fn delete_provider_model_row(&mut self, primary_key: &str) -> Result<bool, StorageError>;
    fn delete_provider_model_index_row(
        &mut self,
        provider_id: &str,
        model: &str,
    ) -> Result<bool, StorageError>;
    fn delete_provider_model_index_key(&mut self, index_key: &str) -> Result<bool, StorageError>;
    fn provider_model_index_rows_window(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
}

/// Route-target and proxy reverse indexes drained before the finish step.
pub trait ProviderDeletionRouteTargetStore {
    fn provider_route_target_rows_window(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    fn route_target_record(&self, target_key: &str) -> Result<Option<Record>, StorageError>;
    fn delete_route_target_row(&mut self, target_key: &str) -> Result<bool, StorageError>;
    fn delete_route_target_provider_index_row(
        &mut self,
        index_key: &str,
    ) -> Result<bool, StorageError>;
    fn delete_proxy_provider_index_row(
        &mut self,
        proxy_id: &str,
        provider_id: &str,
    ) -> Result<bool, StorageError>;
}

/// Full deletion-phase view for the recovery worker, which runs every
/// phase. Narrower callers name the single slice they need instead.
pub trait ProviderDeletionStore:
    ProviderDeletionIdentityStore
    + ProviderDeletionApiKeyStore
    + ProviderDeletionModelStore
    + ProviderDeletionRouteTargetStore
{
}

impl<T> ProviderDeletionStore for T where
    T: ProviderDeletionIdentityStore
        + ProviderDeletionApiKeyStore
        + ProviderDeletionModelStore
        + ProviderDeletionRouteTargetStore
{
}

/// Pending-deletion lookup read by the recovery worker (read-only view).
pub trait PendingProviderDeletionStore {
    fn pending_provider_deletion(&self) -> Result<Option<String>, StorageError>;
}

impl ProviderDeletionIdentityStore for WriteTxn<'_, '_> {
    fn delete_provider_row(&mut self, provider_id: &str) -> Result<bool, StorageError> {
        self.delete(Table::Providers, provider_id)
    }
    fn put_provider_deletion_index(&mut self, provider_id: &str) -> Result<(), StorageError> {
        let key = provider_deletion_index_key(provider_id)?;
        self.put(Table::Indexes, &key, &provider_id.to_owned())
    }
    fn delete_provider_deletion_index(&mut self, provider_id: &str) -> Result<bool, StorageError> {
        let key = provider_deletion_index_key(provider_id)?;
        self.delete(Table::Indexes, &key)
    }
    fn decrement_provider_count(&mut self) -> Result<(), StorageError> {
        let count = self
            .get::<i64>(Table::Meta, "provider_count")?
            .ok_or_else(|| StorageError::Invalid("provider counter is missing".to_owned()))?;
        self.put(
            Table::Meta,
            "provider_count",
            &count.saturating_sub(1).max(0),
        )
    }
}

impl ProviderDeletionApiKeyStore for WriteTxn<'_, '_> {
    fn provider_api_key_rows_window(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        let prefix = crate::infra::db::keys::provider_api_key_index_prefix(provider_id, false)?;
        self.scan_prefix::<String>(Table::ProviderApiKeyIndex, &prefix, limit)
    }
    fn delete_provider_api_key_row(&mut self, key_id: &str) -> Result<bool, StorageError> {
        self.delete(Table::ProviderApiKeys, key_id)
    }
    fn delete_provider_api_key_created_row(
        &mut self,
        index_key: &str,
    ) -> Result<bool, StorageError> {
        self.delete(Table::ProviderApiKeyCreatedIndex, index_key)
    }
    fn delete_provider_api_key_index_row(&mut self, index_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::ProviderApiKeyIndex, index_key)
    }
    fn delete_provider_api_key_availability_row(
        &mut self,
        index_key: &str,
    ) -> Result<bool, StorageError> {
        self.delete(Table::ProviderApiKeyAvailabilityIndex, index_key)
    }
    fn delete_provider_usage_meters_prefix(&mut self, key_id: &str) -> Result<(), StorageError> {
        self.delete_prefix(Table::ProviderUsageMeters, &format!("{key_id}/"))
            .map(|_| ())
    }
    fn provider_api_key_availability_rows_window(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        let prefix = crate::infra::db::keys::provider_api_key_index_prefix(provider_id, true)?;
        self.scan_prefix::<String>(Table::ProviderApiKeyAvailabilityIndex, &prefix, limit)
    }
    fn provider_api_key_created_rows_window(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        let prefix = crate::infra::db::keys::provider_api_key_created_prefix(provider_id)?;
        self.scan_prefix::<String>(Table::ProviderApiKeyCreatedIndex, &prefix, limit)
    }
}

impl ProviderDeletionModelStore for WriteTxn<'_, '_> {
    fn provider_model_rows_page(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        let prefix = crate::infra::db::keys::provider_model_prefix(provider_id)?;
        self.scan_prefix::<Record>(Table::ProviderModels, &prefix, limit)
    }
    fn delete_provider_model_row(&mut self, primary_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::ProviderModels, primary_key)
    }
    fn delete_provider_model_index_row(
        &mut self,
        provider_id: &str,
        model: &str,
    ) -> Result<bool, StorageError> {
        let key = crate::infra::db::keys::provider_model_index_key(provider_id, model)?;
        self.delete(Table::ProviderModelIndex, &key)
    }
    fn delete_provider_model_index_key(&mut self, index_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::ProviderModelIndex, index_key)
    }
    fn provider_model_index_rows_window(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        let prefix = crate::infra::db::keys::provider_model_index_prefix(provider_id)?;
        self.scan_prefix::<String>(Table::ProviderModelIndex, &prefix, limit)
    }
}

impl ProviderDeletionRouteTargetStore for WriteTxn<'_, '_> {
    fn provider_route_target_rows_window(
        &mut self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        let prefix = crate::infra::db::stores::route_target_provider_index_prefix(provider_id)?;
        self.scan_prefix::<String>(Table::RouteTargetProviderIndex, &prefix, limit)
    }
    fn route_target_record(&self, target_key: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::RouteTargets, target_key)
    }
    fn delete_route_target_row(&mut self, target_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::RouteTargets, target_key)
    }
    fn delete_route_target_provider_index_row(
        &mut self,
        index_key: &str,
    ) -> Result<bool, StorageError> {
        self.delete(Table::RouteTargetProviderIndex, index_key)
    }
    fn delete_proxy_provider_index_row(
        &mut self,
        proxy_id: &str,
        provider_id: &str,
    ) -> Result<bool, StorageError> {
        let key = crate::infra::db::proxies::proxy_provider_index_key(proxy_id, provider_id)?;
        self.delete(Table::ProxyProviderIndex, &key)
    }
}

impl PendingProviderDeletionStore for WriteTxn<'_, '_> {
    fn pending_provider_deletion(&self) -> Result<Option<String>, StorageError> {
        let rows = self.scan_prefix::<String>(Table::Indexes, "provider_deleting/", 1)?;
        Ok(rows.into_iter().next().map(|(_, id)| id))
    }
}

impl PendingProviderDeletionStore for ReadTxn<'_, '_> {
    fn pending_provider_deletion(&self) -> Result<Option<String>, StorageError> {
        let rows = self.scan_prefix::<String>(Table::Indexes, "provider_deleting/", 1)?;
        Ok(rows.into_iter().next().map(|(_, id)| id))
    }
}
