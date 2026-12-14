//! Route/combo store traits implemented on both transaction views.
//! Split from stores along the route domain boundary: route rows, route
//! targets, and their name/provider/combo indexes live here.

use super::hex_component;
use crate::infra::storage::{ReadTxn, Record, StorageError, Table, WriteTxn};

/// Route/combo reads for gateway flattening and validation.
pub trait RouteStore {
    fn route_record(&self, route_id: &str) -> Result<Option<Record>, StorageError>;
    fn route_targets(
        &self,
        route_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError>;
    fn route_ids_by_name(&self, name: &str, limit: usize) -> Result<Vec<String>, StorageError>;
    /// Bounded prefix scan over the route-name index (dashboard combo count).
    fn route_name_index_page(&self, limit: usize) -> Result<Vec<(String, String)>, StorageError>;
    /// Bounded cursor scan over the route-name index (paged combo list).
    fn route_name_index_after(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    /// Bounded prefix scan over the provider reverse target index.
    fn route_target_provider_index_page(
        &self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    fn route_target_record(&self, target_key: &str) -> Result<Option<Record>, StorageError>;
    /// Bounded scan of the combo reverse target index for one combo.
    fn route_target_combo_index_page(
        &self,
        combo_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    /// Bounded scan of every route target (combo model catalog build).
    fn all_route_target_rows(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError>;
}

/// Route/combo writes; used inside caller-owned write transactions so
/// create/update/delete stay atomic across route, name, and target indexes.
pub trait RouteStoreMut: RouteStore {
    fn put_route(&mut self, route_id: &str, record: &Record) -> Result<(), StorageError>;
    fn delete_route(&mut self, route_id: &str) -> Result<bool, StorageError>;
    fn put_route_name_index(&mut self, index_key: &str, route_id: &str)
    -> Result<(), StorageError>;
    fn delete_route_name_index(&mut self, index_key: &str) -> Result<bool, StorageError>;
    fn put_route_target(&mut self, target_key: &str, record: &Record) -> Result<(), StorageError>;
    fn put_route_target_if_absent(
        &mut self,
        target_key: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
    fn delete_route_target(&mut self, target_key: &str) -> Result<bool, StorageError>;
    fn put_route_target_provider_index(
        &mut self,
        index_key: &str,
        target_key: &str,
    ) -> Result<(), StorageError>;
    fn delete_route_target_provider_index(
        &mut self,
        provider_id: &str,
        target_key: &str,
    ) -> Result<bool, StorageError>;
    fn put_route_target_combo_index(
        &mut self,
        index_key: &str,
        route_id: &str,
    ) -> Result<(), StorageError>;
    fn delete_route_target_combo_index(
        &mut self,
        combo_id: &str,
        target_key: &str,
    ) -> Result<bool, StorageError>;
    fn delete_route_target_combo_index_key(
        &mut self,
        index_key: &str,
    ) -> Result<bool, StorageError>;
}

pub fn route_target_prefix(route_id: &str) -> Result<String, StorageError> {
    let prefix = format!("r/{}/", hex_component(route_id));
    crate::infra::storage::validate_key(&prefix)?;
    Ok(prefix)
}
pub fn route_target_key(
    route_id: &str,
    priority: u32,
    ordinal: usize,
) -> Result<String, StorageError> {
    let ordinal = u32::try_from(ordinal)
        .map_err(|_| StorageError::Invalid("too many route targets".to_owned()))?;
    let key = format!("r/{}/{priority:010}/{ordinal:010}", hex_component(route_id));
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}
pub fn route_name_index_key(name: &str, id: &str) -> Result<String, StorageError> {
    let key = format!("name/{name}\u{1}{id}");
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}
pub fn route_name_index_exact_prefix(name: &str) -> Result<String, StorageError> {
    let key = format!("name/{name}\u{1}");
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}
pub fn route_target_provider_index_prefix(provider_id: &str) -> Result<String, StorageError> {
    let key = format!("p/{}/", hex_component(provider_id));
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}
pub fn route_target_provider_index_key(
    provider_id: &str,
    target_key: &str,
) -> Result<String, StorageError> {
    let key = format!("p/{}/{target_key}", hex_component(provider_id));
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}
pub fn route_target_combo_index_prefix(combo_id: &str) -> Result<String, StorageError> {
    let key = format!("c/{}/", hex_component(combo_id));
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}
pub fn route_target_combo_index_key(
    combo_id: &str,
    target_key: &str,
) -> Result<String, StorageError> {
    let key = format!("c/{}/{target_key}", hex_component(combo_id));
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}

impl RouteStore for ReadTxn<'_, '_> {
    fn route_record(&self, route_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::Routes, route_id)
    }
    fn route_targets(
        &self,
        route_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix::<Record>(Table::RouteTargets, &route_target_prefix(route_id)?, limit)
    }
    fn route_ids_by_name(&self, name: &str, limit: usize) -> Result<Vec<String>, StorageError> {
        let prefix = route_name_index_exact_prefix(name)?;
        Ok(self
            .scan_prefix::<String>(Table::RouteNameIndex, &prefix, limit)?
            .into_iter()
            .map(|(_, id)| id)
            .collect())
    }
    fn route_name_index_page(&self, limit: usize) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix::<String>(Table::RouteNameIndex, "name/", limit)
    }
    fn route_name_index_after(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_after::<String>(Table::RouteNameIndex, "name/", after, limit)
    }
    fn route_target_provider_index_page(
        &self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        let prefix = route_target_provider_index_prefix(provider_id)?;
        self.scan_prefix::<String>(Table::RouteTargetProviderIndex, &prefix, limit)
    }
    fn route_target_record(&self, target_key: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::RouteTargets, target_key)
    }
    fn route_target_combo_index_page(
        &self,
        combo_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        let prefix = route_target_combo_index_prefix(combo_id)?;
        self.scan_prefix::<String>(Table::RouteTargetComboIndex, &prefix, limit)
    }
    fn all_route_target_rows(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix::<Record>(Table::RouteTargets, "", limit)
    }
}
impl RouteStore for WriteTxn<'_, '_> {
    fn route_record(&self, route_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::Routes, route_id)
    }
    fn route_targets(
        &self,
        route_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix::<Record>(Table::RouteTargets, &route_target_prefix(route_id)?, limit)
    }
    fn route_ids_by_name(&self, name: &str, limit: usize) -> Result<Vec<String>, StorageError> {
        let prefix = route_name_index_exact_prefix(name)?;
        Ok(self
            .scan_prefix::<String>(Table::RouteNameIndex, &prefix, limit)?
            .into_iter()
            .map(|(_, id)| id)
            .collect())
    }
    fn route_name_index_page(&self, limit: usize) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix::<String>(Table::RouteNameIndex, "name/", limit)
    }
    fn route_name_index_after(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_after::<String>(Table::RouteNameIndex, "name/", after, limit)
    }
    fn route_target_provider_index_page(
        &self,
        provider_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        let prefix = route_target_provider_index_prefix(provider_id)?;
        self.scan_prefix::<String>(Table::RouteTargetProviderIndex, &prefix, limit)
    }
    fn route_target_record(&self, target_key: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::RouteTargets, target_key)
    }
    fn route_target_combo_index_page(
        &self,
        combo_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        let prefix = route_target_combo_index_prefix(combo_id)?;
        self.scan_prefix::<String>(Table::RouteTargetComboIndex, &prefix, limit)
    }
    fn all_route_target_rows(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix::<Record>(Table::RouteTargets, "", limit)
    }
}
impl RouteStoreMut for WriteTxn<'_, '_> {
    fn put_route(&mut self, route_id: &str, record: &Record) -> Result<(), StorageError> {
        self.put(Table::Routes, route_id, record)
    }
    fn delete_route(&mut self, route_id: &str) -> Result<bool, StorageError> {
        self.delete(Table::Routes, route_id)
    }
    fn put_route_name_index(
        &mut self,
        index_key: &str,
        route_id: &str,
    ) -> Result<(), StorageError> {
        self.put(Table::RouteNameIndex, index_key, &route_id.to_owned())
    }
    fn delete_route_name_index(&mut self, index_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::RouteNameIndex, index_key)
    }
    fn put_route_target(&mut self, target_key: &str, record: &Record) -> Result<(), StorageError> {
        self.put(Table::RouteTargets, target_key, record)
    }
    fn put_route_target_if_absent(
        &mut self,
        target_key: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::RouteTargets, target_key, record)
    }
    fn delete_route_target(&mut self, target_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::RouteTargets, target_key)
    }
    fn put_route_target_provider_index(
        &mut self,
        index_key: &str,
        target_key: &str,
    ) -> Result<(), StorageError> {
        self.put(
            Table::RouteTargetProviderIndex,
            index_key,
            &target_key.to_owned(),
        )
    }
    fn delete_route_target_provider_index(
        &mut self,
        provider_id: &str,
        target_key: &str,
    ) -> Result<bool, StorageError> {
        let key = route_target_provider_index_key(provider_id, target_key)?;
        self.delete(Table::RouteTargetProviderIndex, &key)
    }
    fn put_route_target_combo_index(
        &mut self,
        index_key: &str,
        route_id: &str,
    ) -> Result<(), StorageError> {
        self.put(
            Table::RouteTargetComboIndex,
            index_key,
            &route_id.to_owned(),
        )
    }
    fn delete_route_target_combo_index(
        &mut self,
        combo_id: &str,
        target_key: &str,
    ) -> Result<bool, StorageError> {
        let key = route_target_combo_index_key(combo_id, target_key)?;
        self.delete(Table::RouteTargetComboIndex, &key)
    }
    fn delete_route_target_combo_index_key(
        &mut self,
        index_key: &str,
    ) -> Result<bool, StorageError> {
        self.delete(Table::RouteTargetComboIndex, index_key)
    }
}
