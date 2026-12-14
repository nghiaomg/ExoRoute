//! Gateway API-key and admin-auth store traits implemented on both
//! transaction views. Split from stores along the access boundary:
//! API-key lookup/touch and the admin-auth singleton plus session families.

use crate::infra::storage::{ReadTxn, Record, StorageError, Table, WriteTxn};

/// Gateway API-key reads/writes (auth lookup and last-used touch).
pub trait ApiKeyStore {
    fn api_key_by_token_hash(
        &self,
        token_hash: &[u8],
    ) -> Result<Option<(String, Record)>, StorageError>;
    fn api_key_record(&self, key_id: &str) -> Result<Option<Record>, StorageError>;
    fn touch_api_key_last_used(
        &mut self,
        key_id: &str,
        timestamp: &str,
    ) -> Result<(), StorageError>;
    /// Bounded prefix scan over the API-key created index (dashboard counts).
    fn api_key_created_index_page(
        &self,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    fn put_api_key(&mut self, key_id: &str, record: &Record) -> Result<(), StorageError>;
    fn put_api_key_if_absent(&mut self, key_id: &str, record: &Record) -> Result<(), StorageError>;
    fn put_api_key_created_index(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn put_api_key_created_index_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn put_api_key_token_index(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn put_api_key_token_index_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError>;
    fn delete_api_key(&mut self, key_id: &str) -> Result<bool, StorageError>;
    fn delete_api_key_created_index(&mut self, index_key: &str) -> Result<bool, StorageError>;
    fn delete_api_key_token_index(&mut self, index_key: &str) -> Result<bool, StorageError>;
    fn api_key_token_owner(&self, index_key: &str) -> Result<Option<String>, StorageError>;
    fn api_key_created_index_after(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
}

/// Admin-auth singleton and session-family reads (login/session handlers).
pub trait AdminAuthStore {
    fn admin_auth_record(&self) -> Result<Option<Record>, StorageError>;
    fn refresh_token_record(&self, token_key: &str) -> Result<Option<Record>, StorageError>;
    fn session_family_record(&self, family_id: &str) -> Result<Option<Record>, StorageError>;
    /// Bounded prefix scan over the session created-index (cleanup/cap).
    fn session_created_index_page(
        &self,
        prefix: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    /// Bounded cursor scan over the session created-index.
    fn session_created_index_after(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
    /// Bounded cursor scan over every session family row (revoke-all).
    fn session_families_after(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError>;
}

/// Admin session writes; used inside caller-owned write transactions so
/// issue/rotate/revoke stay atomic across family, token, and indexes.
pub trait AdminAuthStoreMut: AdminAuthStore {
    fn put_session_family(&mut self, family_id: &str, record: &Record) -> Result<(), StorageError>;
    fn put_session_family_if_absent(
        &mut self,
        family_id: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
    fn delete_session_family(&mut self, family_id: &str) -> Result<bool, StorageError>;
    fn put_refresh_token(&mut self, token_key: &str, record: &Record) -> Result<(), StorageError>;
    fn put_refresh_token_if_absent(
        &mut self,
        token_key: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
    fn delete_refresh_token(&mut self, token_key: &str) -> Result<bool, StorageError>;
    fn put_session_index(&mut self, index_key: &str, value: &str) -> Result<(), StorageError>;
    fn put_session_index_if_absent(
        &mut self,
        index_key: &str,
        value: &str,
    ) -> Result<(), StorageError>;
    fn delete_session_index(&mut self, index_key: &str) -> Result<bool, StorageError>;
    fn put_admin_auth(&mut self, record: &Record) -> Result<(), StorageError>;
    fn put_admin_auth_if_absent(&mut self, record: &Record) -> Result<(), StorageError>;
}

/// Durable key-portal session revocations (logout tombstones).
pub trait KeyPortalRevocationStore {
    fn put_key_portal_revocation(
        &mut self,
        nonce: &str,
        expires_at: i64,
    ) -> Result<(), StorageError>;
    fn key_portal_revocation(&self, nonce: &str) -> Result<Option<Record>, StorageError>;
}

impl KeyPortalRevocationStore for ReadTxn<'_, '_> {
    fn put_key_portal_revocation(
        &mut self,
        _nonce: &str,
        _expires_at: i64,
    ) -> Result<(), StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn key_portal_revocation(&self, nonce: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::KeyPortalRevokedSessions, nonce)
    }
}

impl KeyPortalRevocationStore for WriteTxn<'_, '_> {
    fn put_key_portal_revocation(
        &mut self,
        nonce: &str,
        expires_at: i64,
    ) -> Result<(), StorageError> {
        let record =
            Record::new().with("expires_at", crate::infra::storage::Field::I64(expires_at));
        self.put(Table::KeyPortalRevokedSessions, nonce, &record)
    }
    fn key_portal_revocation(&self, nonce: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::KeyPortalRevokedSessions, nonce)
    }
}

pub fn api_key_token_index_key(token_hash: &[u8]) -> String {
    format!("token/{}", hex_component_bytes(token_hash))
}
fn hex_component_bytes(value: &[u8]) -> String {
    let mut encoded = String::with_capacity(value.len().saturating_mul(2));
    for byte in value {
        use std::fmt::Write as _;
        let _ = write!(encoded, "{byte:02x}");
    }
    encoded
}

pub fn api_key_index_key(created_at: &str, id: &str) -> Result<String, StorageError> {
    let key = format!(
        "created/{}/{}/{}",
        reverse_lexical(created_at),
        reverse_lexical(id),
        id
    );
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}
fn reverse_lexical(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len().saturating_mul(2).saturating_add(2));
    for byte in value.bytes() {
        use std::fmt::Write as _;
        let _ = write!(encoded, "{:02x}", 255_u8.saturating_sub(byte));
    }
    encoded.push_str("ff");
    encoded
}

impl ApiKeyStore for ReadTxn<'_, '_> {
    fn api_key_by_token_hash(
        &self,
        token_hash: &[u8],
    ) -> Result<Option<(String, Record)>, StorageError> {
        let index_key = api_key_token_index_key(token_hash);
        let Some(id) = self.get::<String>(Table::ApiKeyTokenIndex, &index_key)? else {
            return Ok(None);
        };
        let Some(record) = self.get::<Record>(Table::ApiKeys, &id)? else {
            return Err(StorageError::Invalid(
                "API key token index points to a missing key".to_owned(),
            ));
        };
        Ok(Some((id, record)))
    }
    fn api_key_record(&self, key_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::ApiKeys, key_id)
    }
    fn touch_api_key_last_used(
        &mut self,
        _key_id: &str,
        _timestamp: &str,
    ) -> Result<(), StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn api_key_created_index_page(
        &self,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix::<String>(Table::ApiKeyIndex, "created/", limit)
    }
    fn put_api_key(&mut self, _key_id: &str, _record: &Record) -> Result<(), StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn put_api_key_if_absent(
        &mut self,
        _key_id: &str,
        _record: &Record,
    ) -> Result<(), StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn put_api_key_created_index(
        &mut self,
        _index_key: &str,
        _key_id: &str,
    ) -> Result<(), StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn put_api_key_created_index_if_absent(
        &mut self,
        _index_key: &str,
        _key_id: &str,
    ) -> Result<(), StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn put_api_key_token_index(
        &mut self,
        _index_key: &str,
        _key_id: &str,
    ) -> Result<(), StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn put_api_key_token_index_if_absent(
        &mut self,
        _index_key: &str,
        _key_id: &str,
    ) -> Result<(), StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn delete_api_key(&mut self, _key_id: &str) -> Result<bool, StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn delete_api_key_created_index(&mut self, _index_key: &str) -> Result<bool, StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn delete_api_key_token_index(&mut self, _index_key: &str) -> Result<bool, StorageError> {
        Err(StorageError::Invalid(
            "read transaction cannot write".to_owned(),
        ))
    }
    fn api_key_token_owner(&self, index_key: &str) -> Result<Option<String>, StorageError> {
        self.get::<String>(Table::ApiKeyTokenIndex, index_key)
    }
    fn api_key_created_index_after(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_after::<String>(Table::ApiKeyIndex, prefix, after, limit)
    }
}

impl AdminAuthStore for ReadTxn<'_, '_> {
    fn admin_auth_record(&self) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::AdminAuth, crate::infra::db::SINGLETON_KEY)
    }
    fn refresh_token_record(&self, token_key: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::AdminRefreshTokens, token_key)
    }
    fn session_family_record(&self, family_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::AdminSessionFamilies, family_id)
    }
    fn session_created_index_page(
        &self,
        prefix: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix::<String>(Table::SessionIndex, prefix, limit)
    }
    fn session_created_index_after(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_after::<String>(Table::SessionIndex, prefix, after, limit)
    }
    fn session_families_after(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix_after::<Record>(Table::AdminSessionFamilies, "", after, limit)
    }
}

impl ApiKeyStore for WriteTxn<'_, '_> {
    fn api_key_by_token_hash(
        &self,
        token_hash: &[u8],
    ) -> Result<Option<(String, Record)>, StorageError> {
        let index_key = api_key_token_index_key(token_hash);
        let Some(id) = self.get::<String>(Table::ApiKeyTokenIndex, &index_key)? else {
            return Ok(None);
        };
        let Some(record) = self.get::<Record>(Table::ApiKeys, &id)? else {
            return Err(StorageError::Invalid(
                "API key token index points to a missing key".to_owned(),
            ));
        };
        Ok(Some((id, record)))
    }
    fn api_key_record(&self, key_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::ApiKeys, key_id)
    }
    fn touch_api_key_last_used(
        &mut self,
        key_id: &str,
        timestamp: &str,
    ) -> Result<(), StorageError> {
        use crate::infra::db::fields::api_key_fields as f;
        use crate::infra::storage::Field;
        let Some(mut record) = self.get::<Record>(Table::ApiKeys, key_id)? else {
            return Ok(());
        };
        record.insert(f::LAST_USED_AT, Field::Text(timestamp.to_owned()));
        self.put(Table::ApiKeys, key_id, &record)
    }
    fn api_key_created_index_page(
        &self,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix::<String>(Table::ApiKeyIndex, "created/", limit)
    }
    fn put_api_key(&mut self, key_id: &str, record: &Record) -> Result<(), StorageError> {
        self.put(Table::ApiKeys, key_id, record)
    }
    fn put_api_key_if_absent(&mut self, key_id: &str, record: &Record) -> Result<(), StorageError> {
        self.put_if_absent(Table::ApiKeys, key_id, record)
    }
    fn put_api_key_created_index(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        self.put(Table::ApiKeyIndex, index_key, &key_id.to_owned())
    }
    fn put_api_key_created_index_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::ApiKeyIndex, index_key, &key_id.to_owned())
    }
    fn put_api_key_token_index(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        self.put(Table::ApiKeyTokenIndex, index_key, &key_id.to_owned())
    }
    fn put_api_key_token_index_if_absent(
        &mut self,
        index_key: &str,
        key_id: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::ApiKeyTokenIndex, index_key, &key_id.to_owned())
    }
    fn delete_api_key(&mut self, key_id: &str) -> Result<bool, StorageError> {
        self.delete(Table::ApiKeys, key_id)
    }
    fn delete_api_key_created_index(&mut self, index_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::ApiKeyIndex, index_key)
    }
    fn delete_api_key_token_index(&mut self, index_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::ApiKeyTokenIndex, index_key)
    }
    fn api_key_token_owner(&self, index_key: &str) -> Result<Option<String>, StorageError> {
        self.get::<String>(Table::ApiKeyTokenIndex, index_key)
    }
    fn api_key_created_index_after(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_after::<String>(Table::ApiKeyIndex, prefix, after, limit)
    }
}

impl AdminAuthStore for WriteTxn<'_, '_> {
    fn admin_auth_record(&self) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::AdminAuth, crate::infra::db::SINGLETON_KEY)
    }
    fn refresh_token_record(&self, token_key: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::AdminRefreshTokens, token_key)
    }
    fn session_family_record(&self, family_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::AdminSessionFamilies, family_id)
    }
    fn session_created_index_page(
        &self,
        prefix: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix::<String>(Table::SessionIndex, prefix, limit)
    }
    fn session_created_index_after(
        &self,
        prefix: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix_after::<String>(Table::SessionIndex, prefix, after, limit)
    }
    fn session_families_after(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix_after::<Record>(Table::AdminSessionFamilies, "", after, limit)
    }
}

impl AdminAuthStoreMut for WriteTxn<'_, '_> {
    fn put_session_family(&mut self, family_id: &str, record: &Record) -> Result<(), StorageError> {
        self.put(Table::AdminSessionFamilies, family_id, record)
    }
    fn put_session_family_if_absent(
        &mut self,
        family_id: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::AdminSessionFamilies, family_id, record)
    }
    fn delete_session_family(&mut self, family_id: &str) -> Result<bool, StorageError> {
        self.delete(Table::AdminSessionFamilies, family_id)
    }
    fn put_refresh_token(&mut self, token_key: &str, record: &Record) -> Result<(), StorageError> {
        self.put(Table::AdminRefreshTokens, token_key, record)
    }
    fn put_refresh_token_if_absent(
        &mut self,
        token_key: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::AdminRefreshTokens, token_key, record)
    }
    fn delete_refresh_token(&mut self, token_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::AdminRefreshTokens, token_key)
    }
    fn put_session_index(&mut self, index_key: &str, value: &str) -> Result<(), StorageError> {
        self.put(Table::SessionIndex, index_key, &value.to_owned())
    }
    fn put_session_index_if_absent(
        &mut self,
        index_key: &str,
        value: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::SessionIndex, index_key, &value.to_owned())
    }
    fn delete_session_index(&mut self, index_key: &str) -> Result<bool, StorageError> {
        self.delete(Table::SessionIndex, index_key)
    }
    fn put_admin_auth(&mut self, record: &Record) -> Result<(), StorageError> {
        self.put(Table::AdminAuth, crate::infra::db::SINGLETON_KEY, record)
    }
    fn put_admin_auth_if_absent(&mut self, record: &Record) -> Result<(), StorageError> {
        self.put_if_absent(Table::AdminAuth, crate::infra::db::SINGLETON_KEY, record)
    }
}
