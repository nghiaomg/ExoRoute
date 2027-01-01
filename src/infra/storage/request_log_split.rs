//! One-time move of request-log rows from the main database file into the
//! request-log file, for databases written before the split.
//!
//! Each batch is copied and committed to the request-log file first, then
//! deleted from the main file in a second transaction. A crash between the
//! two leaves the row in both files; the next open copies it again (an
//! idempotent upsert) and finishes the delete. Reads only use the request-log
//! file, so the duplicate is never visible.

use crate::infra::storage::{StorageError, Table, sql};
use rusqlite::{Connection, TransactionBehavior};

const MOVE_BATCH_ROWS: i64 = 256;

/// Move every request-log row out of `main`. A no-op once `main` has none.
pub(super) fn move_legacy_rows(
    main: &mut Connection,
    requests: &mut Connection,
) -> Result<(), StorageError> {
    for table in [Table::RequestLogs, Table::RequestLogIndex] {
        loop {
            let batch = next_batch(main, table)?;
            if batch.is_empty() {
                break;
            }
            let copy = requests.transaction_with_behavior(TransactionBehavior::Immediate)?;
            for (key, encoding, value) in &batch {
                sql::upsert(&copy, table, key, *encoding, value)?;
            }
            copy.commit()?;

            let delete = main.transaction_with_behavior(TransactionBehavior::Immediate)?;
            for (key, _, _) in &batch {
                sql::delete_key(&delete, table, key)?;
            }
            delete.commit()?;
        }
    }
    Ok(())
}

fn next_batch(
    main: &mut Connection,
    table: Table,
) -> Result<Vec<(String, u8, Vec<u8>)>, StorageError> {
    let sql = format!(
        "SELECT key, encoding, value FROM {} ORDER BY key LIMIT ?1",
        table.name()
    );
    let mut statement = main.prepare(&sql)?;
    let mut rows = statement.query([MOVE_BATCH_ROWS])?;
    let mut batch = Vec::new();
    while let Some(row) = rows.next()? {
        let encoding: i64 = row.get(1)?;
        let encoding = u8::try_from(encoding)
            .map_err(|_| StorageError::Backend("stored encoding is out of range".to_owned()))?;
        batch.push((row.get(0)?, encoding, row.get(2)?));
    }
    Ok(batch)
}
