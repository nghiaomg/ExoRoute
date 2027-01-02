//! Fixtures shared by the telemetry tests.

use super::super::*;
use crate::infra::storage::Field;
use std::fs;

/// Remove a test database file and its WAL sidecars. The path is a file in the
/// temporary directory, so only those three files are touched.
pub(super) fn remove_test_database(path: &std::path::Path) {
    for suffix in ["", "-wal", "-shm"] {
        let mut file = path.as_os_str().to_owned();
        file.push(suffix);
        let _ = fs::remove_file(file);
    }
}

pub(super) async fn test_db() -> (Database, std::path::PathBuf) {
    let path = std::env::temp_dir().join(format!("exoroute-telemetry-{}", uuid::Uuid::new_v4()));
    let database = db::connect(&path).await.expect("open test database");
    (database, path)
}

pub(super) fn api_key_record(id: &str) -> Record {
    Record::new()
        .with("id", Field::Text(id.to_owned()))
        .with("name", Field::Text(id.to_owned()))
        .with("request_count", Field::I64(0))
        .with("request_count_generation", Field::I64(0))
}

/// Builds a retained request-log row from the fields the history views read, so
/// each test only spells out the values it asserts on.
pub(super) fn history_row(
    id: &str,
    route_alias: &str,
    provider_id: Option<&str>,
    api_key_id: Option<&str>,
    status: i64,
    duration_ms: i64,
    cost_micro_usd: Option<i64>,
) -> RequestLogRecord {
    RequestLogRecord {
        id: id.to_owned(),
        request_id: format!("request-{id}"),
        route_alias: route_alias.to_owned(),
        route_id: None,
        provider_id: provider_id.map(str::to_owned),
        provider_credential_id: None,
        api_key_id: api_key_id.map(str::to_owned),
        model: "shared/model".to_owned(),
        client_protocol: "chat_completions".to_owned(),
        upstream_protocol: Some("chat_completions".to_owned()),
        proxy_id: None,
        status,
        duration_ms,
        input_tokens: Some(10),
        output_tokens: Some(4),
        cached_tokens: None,
        cache_input_tokens: None,
        reasoning_effort: None,
        cost_micro_usd,
        error: None,
        first_output_ms: None,
        records_attempt: true,
    }
}
