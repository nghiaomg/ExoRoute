//! Stream continuity run/event store traits (gateway journal + replay).
//! Split from `stores` along the continuity lifecycle boundary.

use crate::infra::storage::{ReadTxn, Record, StorageError, Table, WriteTxn};
/// Stream continuity runs/events (gateway journal + replay).
pub trait StreamRunStore {
    fn stream_run(&self, run_id: &str) -> Result<Option<Record>, StorageError>;
    fn stream_runs_page(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError>;
    fn stream_runs_after(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError>;
    fn stream_events_after(
        &self,
        run_id: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError>;
    fn stream_retained_bytes_counter(&self) -> Result<Option<i64>, StorageError>;
    fn stream_run_api_key_index_page(
        &self,
        prefix: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError>;
}

pub trait StreamRunStoreMut: StreamRunStore {
    fn put_stream_run(&mut self, run_id: &str, record: &Record) -> Result<(), StorageError>;
    fn put_stream_run_if_absent(
        &mut self,
        run_id: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
    fn put_stream_event_if_absent(
        &mut self,
        key: &str,
        record: &Record,
    ) -> Result<(), StorageError>;
    fn delete_stream_run(&mut self, run_id: &str) -> Result<bool, StorageError>;
    fn delete_stream_events_prefix(&mut self, run_id: &str) -> Result<usize, StorageError>;
    fn delete_stream_run_api_key_index(&mut self, key: &str) -> Result<bool, StorageError>;
    fn seed_stream_retained_bytes(&mut self, value: i64) -> Result<(), StorageError>;
    fn put_if_absent_stream_run_index(
        &mut self,
        key: &str,
        run_id: &str,
    ) -> Result<(), StorageError>;
}

pub fn stream_run_api_key_index_key(
    api_key_id: &str,
    run_id: &str,
) -> Result<String, StorageError> {
    let key = format!("{api_key_id}/{run_id}");
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}

pub fn stream_event_key(run_id: &str, sequence: i64) -> Result<String, StorageError> {
    if sequence < 0 {
        return Err(StorageError::Invalid(
            "stream event sequence is invalid".to_owned(),
        ));
    }
    let key = format!("{run_id}/{sequence:020}");
    crate::infra::storage::validate_key(&key)?;
    Ok(key)
}

impl StreamRunStore for ReadTxn<'_, '_> {
    fn stream_run(&self, run_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::StreamRuns, run_id)
    }
    fn stream_runs_page(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix::<Record>(Table::StreamRuns, "", limit)
    }
    fn stream_runs_after(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix_after::<Record>(Table::StreamRuns, "", after, limit)
    }
    fn stream_events_after(
        &self,
        run_id: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        let prefix = format!("{run_id}/");
        self.scan_prefix_after::<Record>(Table::StreamEvents, &prefix, after, limit)
    }
    fn stream_retained_bytes_counter(&self) -> Result<Option<i64>, StorageError> {
        self.get::<i64>(Table::Meta, crate::infra::db::STREAM_RETAINED_BYTES_KEY)
    }
    fn stream_run_api_key_index_page(
        &self,
        prefix: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix::<String>(Table::StreamRunApiKeyIndex, prefix, limit)
    }
}
impl StreamRunStore for WriteTxn<'_, '_> {
    fn stream_run(&self, run_id: &str) -> Result<Option<Record>, StorageError> {
        self.get::<Record>(Table::StreamRuns, run_id)
    }
    fn stream_runs_page(&self, limit: usize) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix::<Record>(Table::StreamRuns, "", limit)
    }
    fn stream_runs_after(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        self.scan_prefix_after::<Record>(Table::StreamRuns, "", after, limit)
    }
    fn stream_events_after(
        &self,
        run_id: &str,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, Record)>, StorageError> {
        let prefix = format!("{run_id}/");
        self.scan_prefix_after::<Record>(Table::StreamEvents, &prefix, after, limit)
    }
    fn stream_retained_bytes_counter(&self) -> Result<Option<i64>, StorageError> {
        self.get::<i64>(Table::Meta, crate::infra::db::STREAM_RETAINED_BYTES_KEY)
    }
    fn stream_run_api_key_index_page(
        &self,
        prefix: &str,
        limit: usize,
    ) -> Result<Vec<(String, String)>, StorageError> {
        self.scan_prefix::<String>(Table::StreamRunApiKeyIndex, prefix, limit)
    }
}
impl StreamRunStoreMut for WriteTxn<'_, '_> {
    fn put_stream_run(&mut self, run_id: &str, record: &Record) -> Result<(), StorageError> {
        self.put(Table::StreamRuns, run_id, record)
    }
    fn put_stream_run_if_absent(
        &mut self,
        run_id: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::StreamRuns, run_id, record)
    }
    fn put_stream_event_if_absent(
        &mut self,
        key: &str,
        record: &Record,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::StreamEvents, key, record)
    }
    fn delete_stream_run(&mut self, run_id: &str) -> Result<bool, StorageError> {
        self.delete(Table::StreamRuns, run_id)
    }
    fn delete_stream_events_prefix(&mut self, run_id: &str) -> Result<usize, StorageError> {
        self.delete_prefix(Table::StreamEvents, &format!("{run_id}/"))
    }
    fn delete_stream_run_api_key_index(&mut self, key: &str) -> Result<bool, StorageError> {
        self.delete(Table::StreamRunApiKeyIndex, key)
    }
    fn seed_stream_retained_bytes(&mut self, value: i64) -> Result<(), StorageError> {
        self.put(
            Table::Meta,
            crate::infra::db::STREAM_RETAINED_BYTES_KEY,
            &value,
        )
    }
    fn put_if_absent_stream_run_index(
        &mut self,
        key: &str,
        run_id: &str,
    ) -> Result<(), StorageError> {
        self.put_if_absent(Table::StreamRunApiKeyIndex, key, &run_id.to_owned())
    }
}
