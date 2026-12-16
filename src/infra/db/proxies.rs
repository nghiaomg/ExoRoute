//! Proxy endpoint expansion and proxy index keys for the gateway.
//!
//! The gateway must not import the admin HTTP layer, so this lives in infra
//! where both sides can use it.

use std::collections::HashSet;

use crate::{
    config::{MAX_PROXY_ENDPOINTS, MAX_PROXY_NESTING_DEPTH},
    infra::{
        db::fields::{proxy_endpoint_fields as ef, proxy_fields as pf},
        storage::{ReadTxn, Record, StorageError, Table, WriteTxn},
    },
};

pub struct ProxyEndpointConfig {
    pub endpoint_id: String,
    pub record: Record,
}

pub struct ProxyEndpointGroup {
    pub proxy_id: String,
    pub strategy: String,
    pub enabled: bool,
    pub endpoints: Vec<ProxyEndpointConfig>,
}

fn hex_component(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len().saturating_mul(2));
    for byte in value.bytes() {
        use std::fmt::Write as _;
        let _ = write!(encoded, "{byte:02x}");
    }
    encoded
}

pub fn proxy_endpoint_prefix(proxy_id: &str) -> Result<String, StorageError> {
    let prefix = format!("px/{}/", hex_component(proxy_id));
    crate::infra::storage::validate_key(&prefix)?;
    Ok(prefix)
}
pub fn proxy_endpoint_key(
    proxy_id: &str,
    priority: u32,
    ordinal: usize,
) -> Result<String, StorageError> {
    let ordinal = u32::try_from(ordinal)
        .map_err(|_| StorageError::Invalid("proxy endpoint ordinal is invalid".to_owned()))?;
    let key = format!(
        "{}{priority:010}/{ordinal:010}",
        proxy_endpoint_prefix(proxy_id)?
    );
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}
pub fn proxy_endpoint_key_components(
    key: &str,
    proxy_id: &str,
) -> Result<(u32, u32), &'static str> {
    // Bound mirrors admin validation; keep the storage-level check here so
    // backup validation and admin share one implementation.
    if proxy_id.is_empty() || proxy_id.len() > 256 || proxy_id.bytes().any(|b| b.is_ascii_control())
    {
        return Err("The backup contains a proxy endpoint with an invalid proxy ID.");
    }
    let prefix = proxy_endpoint_prefix(proxy_id)
        .map_err(|_| "The backup contains an invalid proxy endpoint key.")?;
    let suffix = key
        .strip_prefix(&prefix)
        .ok_or("The backup proxy endpoint key does not match its proxy ID.")?;
    let (priority, ordinal) = suffix
        .split_once('/')
        .ok_or("The backup contains an invalid proxy endpoint key.")?;
    if ordinal.contains('/') {
        return Err("The backup contains an invalid proxy endpoint key.");
    }
    let priority_value = priority
        .parse::<u32>()
        .map_err(|_| "The backup contains an invalid proxy endpoint key.")?;
    let ordinal_value = ordinal
        .parse::<u32>()
        .map_err(|_| "The backup contains an invalid proxy endpoint key.")?;
    if priority != format!("{priority_value:010}")
        || ordinal != format!("{ordinal_value:010}")
        || ordinal_value as usize >= MAX_PROXY_ENDPOINTS
    {
        return Err("The backup contains a non-canonical proxy endpoint key.");
    }
    Ok((priority_value, ordinal_value))
}
pub fn proxy_name_index_key(name: &str, id: &str) -> Result<String, StorageError> {
    let key = format!("name/{name}\u{1}{id}");
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}
pub fn proxy_endpoint_ref_index_prefix(proxy_id: &str) -> Result<String, StorageError> {
    let prefix = format!("p/{}/", hex_component(proxy_id));
    crate::infra::storage::validate_key(&prefix)?;
    Ok(prefix)
}
pub fn proxy_endpoint_ref_index_key(
    reference: &str,
    endpoint_key: &str,
) -> Result<String, StorageError> {
    let key = format!(
        "{}{endpoint_key}",
        proxy_endpoint_ref_index_prefix(reference)?
    );
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}
pub fn proxy_provider_index_prefix(proxy_id: &str) -> Result<String, StorageError> {
    let prefix = format!("pr/{}/", hex_component(proxy_id));
    crate::infra::storage::validate_key(&prefix)?;
    Ok(prefix)
}
pub fn proxy_provider_index_key(proxy_id: &str, provider_id: &str) -> Result<String, StorageError> {
    let key = format!(
        "{}{}",
        proxy_provider_index_prefix(proxy_id)?,
        hex_component(provider_id)
    );
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}

pub fn load_proxy_endpoint_configs(
    transaction: &ReadTxn<'_, '_>,
    proxy_id: &str,
) -> Result<ProxyEndpointGroup, StorageError> {
    let Some(proxy) = transaction.get::<Record>(Table::Proxies, proxy_id)? else {
        return Err(StorageError::NotFound);
    };
    let strategy = proxy.text(pf::STRATEGY)?.to_owned();
    let proxy_enabled = proxy.boolean(pf::ENABLED)?;
    if !proxy_enabled {
        return Ok(ProxyEndpointGroup {
            proxy_id: proxy_id.to_owned(),
            strategy,
            enabled: false,
            endpoints: Vec::new(),
        });
    }
    let mut path = HashSet::new();
    let mut scanned = 0_usize;
    let endpoints = expand_proxy(transaction, proxy_id, 0, &mut path, &mut scanned)?;
    Ok(ProxyEndpointGroup {
        proxy_id: proxy_id.to_owned(),
        strategy,
        enabled: proxy.boolean(pf::ENABLED)?,
        endpoints,
    })
}

fn expand_proxy(
    transaction: &ReadTxn<'_, '_>,
    proxy_id: &str,
    depth: usize,
    path: &mut HashSet<String>,
    scanned: &mut usize,
) -> Result<Vec<ProxyEndpointConfig>, StorageError> {
    if depth > MAX_PROXY_NESTING_DEPTH {
        return Err(StorageError::Invalid(
            "proxy reference graph exceeds its nesting limit".to_owned(),
        ));
    }
    if !path.insert(proxy_id.to_owned()) {
        return Err(StorageError::Invalid(
            "proxy reference graph contains a cycle".to_owned(),
        ));
    }
    let result = (|| {
        let Some(proxy) = transaction.get::<Record>(Table::Proxies, proxy_id)? else {
            return Err(StorageError::NotFound);
        };
        if !proxy.boolean(pf::ENABLED)? {
            return Ok(Vec::new());
        }
        let rows = transaction.scan_prefix::<Record>(
            Table::ProxyEndpoints,
            &proxy_endpoint_prefix(proxy_id)?,
            MAX_PROXY_ENDPOINTS,
        )?;
        *scanned = scanned.saturating_add(rows.len());
        if *scanned > MAX_PROXY_ENDPOINTS * (MAX_PROXY_NESTING_DEPTH + 1) {
            return Err(StorageError::Invalid(
                "proxy reference graph exceeds its scan limit".to_owned(),
            ));
        }
        let mut flattened = Vec::with_capacity(rows.len());
        for (_key, endpoint) in rows {
            if !endpoint.boolean(ef::ENABLED)? {
                continue;
            }
            if let Some(reference) = endpoint.optional_text(ef::REF_PROXY_ID)? {
                let nested = expand_proxy(transaction, reference, depth + 1, path, scanned)?;
                flattened.extend(nested);
            } else {
                flattened.push(ProxyEndpointConfig {
                    endpoint_id: endpoint.text(ef::ENDPOINT_ID)?.to_owned(),
                    record: endpoint,
                });
            }
            if flattened.len() > MAX_PROXY_ENDPOINTS {
                return Err(StorageError::Invalid(
                    "expanded proxy has too many endpoints".to_owned(),
                ));
            }
        }
        Ok(flattened)
    })();
    path.remove(proxy_id);
    result
}

/// Proxy-side helpers reused by provider save paths.
pub fn ensure_proxy_bindable_read(
    transaction: &ReadTxn<'_, '_>,
    proxy_id: &str,
) -> Result<(), StorageError> {
    if transaction
        .get::<Record>(Table::Proxies, proxy_id)?
        .is_none()
    {
        return Err(StorageError::Invalid(
            "the selected proxy does not exist".to_owned(),
        ));
    }
    Ok(())
}

pub fn ensure_proxy_bindable_write(
    transaction: &crate::infra::storage::WriteTxn<'_, '_>,
    proxy_id: &str,
) -> Result<(), StorageError> {
    let Some(_proxy) = transaction.get::<Record>(Table::Proxies, proxy_id)? else {
        return Err(StorageError::NotFound);
    };
    Ok(())
}
pub fn set_provider_proxy_binding(
    transaction: &mut crate::infra::storage::WriteTxn<'_, '_>,
    provider_id: &str,
    previous_proxy_id: Option<&str>,
    next_proxy_id: Option<&str>,
) -> Result<(), StorageError> {
    if let Some(previous) = previous_proxy_id
        && Some(previous) != next_proxy_id
    {
        transaction.delete(
            Table::ProxyProviderIndex,
            &proxy_provider_index_key(previous, provider_id)?,
        )?;
    }
    if let Some(next) = next_proxy_id
        && Some(next) != previous_proxy_id
    {
        transaction.put(
            Table::ProxyProviderIndex,
            &proxy_provider_index_key(next, provider_id)?,
            &provider_id.to_owned(),
        )?;
    }
    Ok(())
}

/// Proxy row reads (dashboard display-name resolution and proxy listing).
pub trait ProxyRecordStore {
    fn proxy_record(&self, proxy_id: &str) -> Result<Option<Record>, StorageError>;
    fn proxies_page(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError>;
    fn proxy_endpoints_page(
        &self,
        proxy_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError>;
    fn proxy_provider_count(&self, proxy_id: &str, limit: usize) -> Result<usize, StorageError>;
    /// Bounded scan of the provider reverse index for one proxy.
    fn proxy_provider_bindings_page(
        &self,
        proxy_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
}

/// Bounded scalar counters kept in the meta table (dashboard totals).
pub trait MetaCounterStore {
    fn meta_counter(&self, key: &str) -> Result<Option<i64>, StorageError>;
    fn put_meta_counter(&mut self, key: &str, value: i64) -> Result<(), StorageError>;
    fn proxy_endpoint_ref_rows_after(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    fn proxy_provider_bindings_scan(
        &self,
        prefix: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
}

impl ProxyRecordStore for ReadTxn<'_, '_> {
    fn proxy_record(&self, proxy_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::Proxies, proxy_id)
    }
    fn proxies_page(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix_after::<Record>(Table::Proxies, "", after, limit)
    }
    fn proxy_endpoints_page(
        &self,
        proxy_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        let prefix = crate::infra::db::keys::proxy_endpoint_prefix(proxy_id)?;
        self.scan_prefix::<Record>(Table::ProxyEndpoints, &prefix, limit)
    }
    fn proxy_provider_count(&self, proxy_id: &str, limit: usize) -> Result<usize, StorageError> {
        let prefix = crate::infra::db::keys::proxy_provider_index_prefix(proxy_id)?;
        Ok(self
            .scan_prefix::<String>(Table::ProxyProviderIndex, &prefix, limit)?
            .len())
    }
    fn proxy_provider_bindings_page(
        &self,
        proxy_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        let prefix = crate::infra::db::keys::proxy_provider_index_prefix(proxy_id)?;
        self.scan_prefix::<String>(Table::ProxyProviderIndex, &prefix, limit)
    }
}

impl ProxyRecordStore for WriteTxn<'_, '_> {
    fn proxy_record(&self, proxy_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::Proxies, proxy_id)
    }
    fn proxies_page(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix_after::<Record>(Table::Proxies, "", after, limit)
    }
    fn proxy_endpoints_page(
        &self,
        proxy_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        let prefix = crate::infra::db::keys::proxy_endpoint_prefix(proxy_id)?;
        self.scan_prefix::<Record>(Table::ProxyEndpoints, &prefix, limit)
    }
    fn proxy_provider_count(&self, proxy_id: &str, limit: usize) -> Result<usize, StorageError> {
        let prefix = crate::infra::db::keys::proxy_provider_index_prefix(proxy_id)?;
        Ok(self
            .scan_prefix::<String>(Table::ProxyProviderIndex, &prefix, limit)?
            .len())
    }
    fn proxy_provider_bindings_page(
        &self,
        proxy_id: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        let prefix = crate::infra::db::keys::proxy_provider_index_prefix(proxy_id)?;
        self.scan_prefix::<String>(Table::ProxyProviderIndex, &prefix, limit)
    }
}

/// Proxy row/index/endpoint writes; used inside caller-owned write
/// transactions so multi-table saves stay atomic.
pub trait ProxyStoreMut: ProxyRecordStore {
    fn put_proxy(&mut self, proxy_id: &str, record: &Record) -> Result<(), StorageError>;
    fn put_proxy_if_absent(&mut self, proxy_id: &str, record: &Record) -> Result<(), StorageError>;
    fn delete_proxy_row(&mut self, proxy_id: &str) -> Result<bool, StorageError>;
    fn put_proxy_name_index(&mut self, index_key: &str, proxy_id: &str)
    -> Result<(), StorageError>;
    fn put_proxy_name_index_if_absent(
        &mut self,
        index_key: &str,
        proxy_id: &str,
    ) -> Result<(), StorageError>;
    fn delete_proxy_name_index(&mut self, index_key: &str) -> Result<bool, StorageError>;
    fn put_proxy_endpoint(
        &mut self,
        endpoint_key: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
    fn put_proxy_endpoint_if_absent(
        &mut self,
        endpoint_key: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
    fn delete_proxy_endpoint(&mut self, endpoint_key: &str) -> Result<bool, StorageError>;
    fn put_proxy_endpoint_ref_index(
        &mut self,
        index_key: &str,
        proxy_id: &str,
    ) -> Result<(), StorageError>;
    fn delete_proxy_endpoint_ref_index(&mut self, index_key: &str) -> Result<bool, StorageError>;
    fn put_proxy_provider_index(
        &mut self,
        proxy_id: &str,
        provider_id: &str,
    ) -> Result<(), StorageError>;
    fn delete_proxy_provider_index(
        &mut self,
        proxy_id: &str,
        provider_id: &str,
    ) -> Result<bool, StorageError>;
}

impl ProxyStoreMut for WriteTxn<'_, '_> {
    fn put_proxy(&mut self, proxy_id: &str, record: &Record) -> Result<(), StorageError> {
        self.put(Table::Proxies, proxy_id, record)
    }
    fn put_proxy_if_absent(&mut self, proxy_id: &str, record: &Record) -> Result<(), StorageError> {
        self.put_if_absent(Table::Proxies, proxy_id, record)
    }
    fn delete_proxy_row(&mut self, proxy_id: &str) -> Result<bool, StorageError> {
        self.delete(Table::Proxies, proxy_id)
    }
    fn put_proxy_name_index(
        &mut self,
        index_key: &str,
        proxy_id: &str,
    ) -> Result<(), StorageError> {
        self.put(Table::ProxyNameIndex, index_key, &proxy_id.to_owned())
    }
    fn put_proxy_name_index_if_absent(
        &mut self,
        index_key: &str,
        proxy_id: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::ProxyNameIndex, index_key, &proxy_id.to_owned())
    }
    fn delete_proxy_name_index(&mut self, index_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::ProxyNameIndex, index_key)
    }
    fn put_proxy_endpoint(
        &mut self,
        endpoint_key: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        self.put(Table::ProxyEndpoints, endpoint_key, record)
    }
    fn put_proxy_endpoint_if_absent(
        &mut self,
        endpoint_key: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::ProxyEndpoints, endpoint_key, record)
    }
    fn delete_proxy_endpoint(&mut self, endpoint_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::ProxyEndpoints, endpoint_key)
    }
    fn put_proxy_endpoint_ref_index(
        &mut self,
        index_key: &str,
        proxy_id: &str,
    ) -> Result<(), StorageError> {
        self.put(
            Table::ProxyEndpointRefIndex,
            index_key,
            &proxy_id.to_owned(),
        )
    }
    fn delete_proxy_endpoint_ref_index(&mut self, index_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::ProxyEndpointRefIndex, index_key)
    }
    fn put_proxy_provider_index(
        &mut self,
        proxy_id: &str,
        provider_id: &str,
    ) -> Result<(), StorageError> {
        let key = proxy_provider_index_key(proxy_id, provider_id)?;
        self.put(Table::ProxyProviderIndex, &key, &provider_id.to_owned())
    }
    fn delete_proxy_provider_index(
        &mut self,
        proxy_id: &str,
        provider_id: &str,
    ) -> Result<bool, StorageError> {
        let key = proxy_provider_index_key(proxy_id, provider_id)?;
        self.delete(Table::ProxyProviderIndex, &key)
    }
}

impl MetaCounterStore for ReadTxn<'_, '_> {
    fn meta_counter(&self, key: &str) -> Result<Option<i64>, StorageError> {
        self.get::<i64>(Table::Meta, key)
    }
    fn put_meta_counter(&mut self, _key: &str, _value: i64) -> Result<(), StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn proxy_endpoint_ref_rows_after(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_after::<String>(Table::ProxyEndpointRefIndex, prefix, after, limit)
    }
    fn proxy_provider_bindings_scan(
        &self,
        prefix: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix::<String>(Table::ProxyProviderIndex, prefix, limit)
    }
}

impl MetaCounterStore for WriteTxn<'_, '_> {
    fn meta_counter(&self, key: &str) -> Result<Option<i64>, StorageError> {
        self.get::<i64>(Table::Meta, key)
    }
    fn put_meta_counter(&mut self, key: &str, value: i64) -> Result<(), StorageError> {
        self.put(Table::Meta, key, &value)
    }
    fn proxy_endpoint_ref_rows_after(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_after::<String>(Table::ProxyEndpointRefIndex, prefix, after, limit)
    }
    fn proxy_provider_bindings_scan(
        &self,
        prefix: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix::<String>(Table::ProxyProviderIndex, prefix, limit)
    }
}
