use super::validate_state::ValidationState;
use super::*;

pub(super) fn validate_admin_auth(
    state: &mut ValidationState,
    entry: &SnapshotEntry,
) -> Result<(), &'static str> {
    if entry.key != "singleton" || state.admin_auth_seen {
        return Err("The backup contains an invalid admin authentication record.");
    }
    let record: Record = bincode::deserialize(&entry.value)
        .map_err(|_| "The backup admin authentication record is invalid.")?;
    let password_hash = record
        .text("password_hash")
        .map_err(|_| "The backup admin authentication record is invalid.")?;
    if !super::super::auth::is_supported_admin_password_hash(password_hash) {
        return Err("The backup admin password hash is unsupported or invalid.");
    }
    let _ = record
        .boolean("must_change_password")
        .map_err(|_| "The backup admin authentication record is invalid.")?;
    let _ = record
        .text("updated_at")
        .map_err(|_| "The backup admin authentication record is invalid.")?;
    state.admin_auth_seen = true;
    Ok(())
}
pub(super) fn validate_api_key(
    state: &mut ValidationState,
    entry: &SnapshotEntry,
) -> Result<(), &'static str> {
    let record: Record = bincode::deserialize(&entry.value)
        .map_err(|_| "An API key record in the backup is invalid.")?;
    let id = record
        .text("id")
        .map_err(|_| "An API key record in the backup is invalid.")?;
    if id != entry.key
        || !state.api_keys.insert(id.to_owned())
        || record
            .bytes("token_hash")
            .map_err(|_| "An API key record in the backup is invalid.")?
            .len()
            != 32
    {
        return Err("The backup contains an invalid or duplicate gateway API key.");
    }
    let _ = record
        .boolean("enabled")
        .map_err(|_| "An API key record in the backup is invalid.")?;
    let _ = record
        .text("name")
        .map_err(|_| "An API key record in the backup is invalid.")?;
    // Restored scopes must stay enforceable; a malformed list is
    // rejected here instead of failing every request of that key.
    let _ = crate::security::api_key_scope::ApiKeyScope::from_record(&record)
        .map_err(|_| "The backup contains an invalid gateway API key scope.")?;
    Ok(())
}
pub(super) fn validate_request_log(
    state: &mut ValidationState,
    entry: &SnapshotEntry,
    request_log_dictionary: Option<&[u8]>,
) -> Result<(), &'static str> {
    // Request logs may be stored compressed or raw depending on
    // the build that produced the backup; both are valid, and
    // frames are decoded with the backup's own dictionary.
    let record: Record = crate::infra::storage::decode_request_log_bytes(
        &entry.value,
        request_log_dictionary.as_deref(),
    )
    .map_err(|_| "A request log record in the backup is invalid.")?;
    if record
        .text("id")
        .map_err(|_| "A request log record in the backup is invalid.")?
        != entry.key
    {
        return Err("A request log record has an invalid ID.");
    }
    let _ = record
        .text("created_at")
        .map_err(|_| "A request log record in the backup is invalid.")?;
    Ok(())
}
pub(super) fn validate_provider_usage_meter(
    state: &mut ValidationState,
    entry: &SnapshotEntry,
) -> Result<(), &'static str> {
    let record: Record = bincode::deserialize(&entry.value)
        .map_err(|_| "A provider usage meter record in the backup is invalid.")?;
    let (credential_id, minute_text) = entry
        .key
        .rsplit_once('/')
        .ok_or("A provider usage meter key in the backup is invalid.")?;
    if credential_id.is_empty()
        || credential_id.len() > 256
        || credential_id.contains('/')
        || credential_id.bytes().any(|byte| byte.is_ascii_control())
        || minute_text.len() != 20
        || !minute_text.bytes().all(|byte| byte.is_ascii_digit())
    {
        return Err("A provider usage meter key in the backup is invalid.");
    }
    let minute = minute_text
        .parse::<i64>()
        .map_err(|_| "A provider usage meter key in the backup is invalid.")?;
    if minute < 0
        || record
            .text("credential_id")
            .map_err(|_| "A provider usage meter record in the backup is invalid.")?
            != credential_id
        || record
            .integer("minute")
            .map_err(|_| "A provider usage meter record in the backup is invalid.")?
            != minute
    {
        return Err("A provider usage meter record has an invalid key.");
    }
    for field in [
        "request_count",
        "cost_micro_usd",
        "cost_events",
        "missing_cost_events",
        "input_tokens",
        "output_tokens",
    ] {
        if record
            .integer(field)
            .map_err(|_| "A provider usage meter record in the backup is invalid.")?
            < 0
        {
            return Err("A provider usage meter record contains a negative count.");
        }
    }
    state.meter_credential_ids.insert(credential_id.to_owned());
    Ok(())
}
pub(super) fn validate_output_styles(
    state: &mut ValidationState,
    entry: &SnapshotEntry,
) -> Result<(), &'static str> {
    if entry.key != "singleton" || state.output_styles.is_some() {
        return Err("The backup contains an invalid output styles record.");
    }
    let record: Record = bincode::deserialize(&entry.value)
        .map_err(|_| "The backup output styles record is invalid.")?;
    let snapshot = crate::infra::db::output_styles_from_record(&record)
        .map_err(|_| "The backup output styles record is invalid.")?;
    state.output_styles = Some(snapshot);
    Ok(())
}
