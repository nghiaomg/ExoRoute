//! SQL helpers shared by the read and write transaction views.
//!
//! Table names come only from the static [`Table`] enum, never from input, so
//! formatting them into statements is safe. Keys and values always travel as
//! bound parameters. Key ordering uses SQLite's BINARY collation, which compares
//! UTF-8 bytes exactly like the byte order the previous engine exposed.

use crate::infra::storage::{StorageError, Table, codec};
use rusqlite::{
    Transaction,
    types::{Value, ValueRef},
};
use serde::{Serialize, de::DeserializeOwned};

/// Smallest string that sorts after every key starting with `prefix`, or
/// `None` when no such string exists (the prefix is all maximal code points).
/// SQLite stores LIMIT as a signed 64-bit integer. Callers that mean "no
/// limit" pass `usize::MAX`, which is clamped to the largest value SQLite
/// accepts rather than rejected as a datatype mismatch.
fn limit_parameter(limit: usize) -> i64 {
    i64::try_from(limit).unwrap_or(i64::MAX)
}

pub(super) fn prefix_upper_bound(prefix: &str) -> Option<String> {
    let mut bound = prefix.to_owned();
    while let Some(last) = bound.pop() {
        let mut next = u32::from(last) + 1;
        if (0xD800..=0xDFFF).contains(&next) {
            next = 0xE000;
        }
        if let Some(replacement) = char::from_u32(next) {
            bound.push(replacement);
            return Some(bound);
        }
    }
    None
}

/// Create every table that the storage layer uses. Idempotent, so an existing
/// database opens unchanged and a new one gets the full table set.
pub(super) fn create_schema(connection: &rusqlite::Connection) -> Result<(), StorageError> {
    let transaction = connection.unchecked_transaction()?;
    for &table in Table::ALL {
        let sql = format!(
            "CREATE TABLE IF NOT EXISTS {} (\
             key TEXT PRIMARY KEY NOT NULL, \
             encoding INTEGER NOT NULL, \
             value BLOB NOT NULL) WITHOUT ROWID",
            table.name()
        );
        transaction.execute(&sql, [])?;
    }
    transaction.commit()?;
    Ok(())
}

/// Decode one stored row into a typed record.
pub(super) fn decode_value<T: DeserializeOwned>(
    encoding: u8,
    bytes: &[u8],
) -> Result<T, StorageError> {
    let raw = codec::decode_stored(encoding, bytes)?;
    codec::decode_record(&raw)
}

pub(super) fn get_value<T: DeserializeOwned>(
    transaction: &Transaction<'_>,
    table: Table,
    key: &str,
) -> Result<Option<T>, StorageError> {
    let sql = format!(
        "SELECT encoding, value FROM {} WHERE key = ?1",
        table.name()
    );
    let mut statement = transaction.prepare_cached(&sql)?;
    let mut rows = statement.query([key])?;
    let Some(row) = rows.next()? else {
        return Ok(None);
    };
    let encoding = encoding_of(row.get_ref(0)?)?;
    let bytes = blob_of(row.get_ref(1)?)?;
    decode_value(encoding, bytes).map(Some)
}

pub(super) fn put_value<T: Serialize>(
    transaction: &Transaction<'_>,
    table: Table,
    key: &str,
    value: &T,
) -> Result<(), StorageError> {
    let raw = codec::encode_record(value)?;
    put_raw_value(transaction, table, key, &raw)
}

/// Store one raw bincode payload, compressing it when the table and size call
/// for it. Existing rows are replaced in place.
pub(super) fn put_raw_value(
    transaction: &Transaction<'_>,
    table: Table,
    key: &str,
    raw: &[u8],
) -> Result<(), StorageError> {
    let (encoding, stored) = codec::encode_stored(table, raw)?;
    upsert(transaction, table, key, encoding, &stored)
}

pub(super) fn upsert(
    transaction: &Transaction<'_>,
    table: Table,
    key: &str,
    encoding: u8,
    stored: &[u8],
) -> Result<(), StorageError> {
    let sql = format!(
        "INSERT INTO {} (key, encoding, value) VALUES (?1, ?2, ?3) \
         ON CONFLICT(key) DO UPDATE SET encoding = excluded.encoding, value = excluded.value",
        table.name()
    );
    let mut statement = transaction.prepare_cached(&sql)?;
    statement.execute(rusqlite::params![key, i64::from(encoding), stored])?;
    Ok(())
}

/// Insert a row that must not exist yet. A duplicate key is reported as
/// [`StorageError::Conflict`], never as a silent overwrite.
pub(super) fn insert_new_raw(
    transaction: &Transaction<'_>,
    table: Table,
    key: &str,
    raw: &[u8],
) -> Result<(), StorageError> {
    let (encoding, stored) = codec::encode_stored(table, raw)?;
    let sql = format!(
        "INSERT INTO {} (key, encoding, value) VALUES (?1, ?2, ?3)",
        table.name()
    );
    let mut statement = transaction.prepare_cached(&sql)?;
    match statement.execute(rusqlite::params![key, i64::from(encoding), &*stored]) {
        Ok(_) => Ok(()),
        Err(rusqlite::Error::SqliteFailure(error, _))
            if error.code == rusqlite::ErrorCode::ConstraintViolation =>
        {
            Err(StorageError::Conflict)
        }
        Err(error) => Err(error.into()),
    }
}

pub(super) fn delete_key(
    transaction: &Transaction<'_>,
    table: Table,
    key: &str,
) -> Result<bool, StorageError> {
    let sql = format!("DELETE FROM {} WHERE key = ?1", table.name());
    let mut statement = transaction.prepare_cached(&sql)?;
    Ok(statement.execute([key])? > 0)
}

/// Delete every row whose key starts with `prefix`. The caller rejects the
/// empty prefix, which would mean clearing the whole table.
pub(super) fn delete_prefix(
    transaction: &Transaction<'_>,
    table: Table,
    prefix: &str,
) -> Result<usize, StorageError> {
    let mut clauses = vec!["key >= ?1".to_owned()];
    let mut params = vec![Value::Text(prefix.to_owned())];
    if let Some(upper) = prefix_upper_bound(prefix) {
        params.push(Value::Text(upper));
        clauses.push("key < ?2".to_owned());
    }
    let sql = format!(
        "DELETE FROM {} WHERE {}",
        table.name(),
        clauses.join(" AND ")
    );
    let mut statement = transaction.prepare_cached(&sql)?;
    Ok(statement.execute(rusqlite::params_from_iter(params))?)
}

pub(super) fn clear_table(transaction: &Transaction<'_>, table: Table) -> Result<(), StorageError> {
    let sql = format!("DELETE FROM {}", table.name());
    transaction.execute(&sql, [])?;
    Ok(())
}

/// Visit at most `limit` rows in key order, restricted to `prefix`. With
/// `descending`, rows are visited from the largest key down. `after` is an
/// exclusive cursor: ascending visits keys greater than it, descending visits
/// keys smaller than it. The visitor returns `false` to stop early.
pub(super) fn visit_rows<F>(
    transaction: &Transaction<'_>,
    table: Table,
    prefix: &str,
    after: Option<&str>,
    descending: bool,
    limit: usize,
    mut visit: F,
) -> Result<(), StorageError>
where
    F: FnMut(&str, u8, &[u8]) -> Result<bool, StorageError>,
{
    if limit == 0 {
        return Ok(());
    }
    let mut clauses = Vec::new();
    let mut params = Vec::new();
    if !prefix.is_empty() {
        params.push(Value::Text(prefix.to_owned()));
        clauses.push(format!("key >= ?{}", params.len()));
        if let Some(upper) = prefix_upper_bound(prefix) {
            params.push(Value::Text(upper));
            clauses.push(format!("key < ?{}", params.len()));
        }
    }
    if let Some(cursor) = after {
        params.push(Value::Text(cursor.to_owned()));
        let operator = if descending { "<" } else { ">" };
        clauses.push(format!("key {operator} ?{}", params.len()));
    }
    let where_clause = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };
    params.push(Value::Integer(limit_parameter(limit)));
    let direction = if descending { "DESC" } else { "ASC" };
    let sql = format!(
        "SELECT key, encoding, value FROM {} {where_clause} ORDER BY key {direction} LIMIT ?{}",
        table.name(),
        params.len()
    );
    let mut statement = transaction.prepare_cached(&sql)?;
    let mut rows = statement.query(rusqlite::params_from_iter(params))?;
    while let Some(row) = rows.next()? {
        let key = match row.get_ref(0)? {
            ValueRef::Text(bytes) => std::str::from_utf8(bytes)
                .map_err(|_| StorageError::Backend("stored key is not valid UTF-8".to_owned()))?,
            _ => {
                return Err(StorageError::Backend(
                    "stored key has an unexpected type".to_owned(),
                ));
            }
        };
        let encoding = encoding_of(row.get_ref(1)?)?;
        let bytes = blob_of(row.get_ref(2)?)?;
        if !visit(key, encoding, bytes)? {
            break;
        }
    }
    Ok(())
}

/// Visit rows with `start <= key < end` in descending key order, bounded by `limit`.
pub(super) fn visit_reverse_range<F>(
    transaction: &Transaction<'_>,
    table: Table,
    start: &str,
    end: &str,
    limit: usize,
    mut visit: F,
) -> Result<(), StorageError>
where
    F: FnMut(&str, u8, &[u8]) -> Result<(), StorageError>,
{
    if limit == 0 {
        return Ok(());
    }
    let sql = format!(
        "SELECT key, encoding, value FROM {} WHERE key >= ?1 AND key < ?2 \
         ORDER BY key DESC LIMIT ?3",
        table.name()
    );
    let mut statement = transaction.prepare_cached(&sql)?;
    let mut rows = statement.query(rusqlite::params![start, end, limit_parameter(limit)])?;
    while let Some(row) = rows.next()? {
        let key = match row.get_ref(0)? {
            ValueRef::Text(bytes) => std::str::from_utf8(bytes)
                .map_err(|_| StorageError::Backend("stored key is not valid UTF-8".to_owned()))?,
            _ => {
                return Err(StorageError::Backend(
                    "stored key has an unexpected type".to_owned(),
                ));
            }
        };
        let encoding = encoding_of(row.get_ref(1)?)?;
        let bytes = blob_of(row.get_ref(2)?)?;
        visit(key, encoding, bytes)?;
    }
    Ok(())
}

fn encoding_of(value: ValueRef<'_>) -> Result<u8, StorageError> {
    match value {
        ValueRef::Integer(encoding) => u8::try_from(encoding)
            .map_err(|_| StorageError::Backend("stored encoding is out of range".to_owned())),
        _ => Err(StorageError::Backend(
            "stored encoding has an unexpected type".to_owned(),
        )),
    }
}

fn blob_of(value: ValueRef<'_>) -> Result<&[u8], StorageError> {
    match value {
        ValueRef::Blob(bytes) => Ok(bytes),
        _ => Err(StorageError::Backend(
            "stored value has an unexpected type".to_owned(),
        )),
    }
}
