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
    _state: &mut ValidationState,
    entry: &SnapshotEntry,
    request_log_dictionary: Option<&[u8]>,
) -> Result<(), &'static str> {
    // Request logs may be stored compressed or raw depending on
    // the build that produced the backup; both are valid, and
    // frames are decoded with the backup's own dictionary.
    let record: Record =
        crate::infra::storage::decode_request_log_bytes(&entry.value, request_log_dictionary)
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

/// Integrations hold webhook settings (key `webhooks`) and budget-alert
/// sent markers (`budget-alert/{key_id}/{stage}`). A crafted backup must not
/// be able to (a) smuggle a local webhook URL past the destination machine's
/// egress policy via a forged `allow_local_snapshot`, or (b) pre-seed budget
/// markers to silently suppress budget alerts. Webhook validation therefore
/// runs with the destination policy, and budget markers are never restored:
/// the restore path drops them so alerts re-arm from real spend.
pub(super) fn validate_integration(
    state: &mut ValidationState,
    entry: &SnapshotEntry,
    allow_private_provider_urls: bool,
) -> Result<(), &'static str> {
    let record: Record = bincode::deserialize(&entry.value)
        .map_err(|_| "An integration record in the backup is invalid.")?;
    if entry.key == crate::infra::db::webhooks::SETTINGS_KEY {
        if state.webhook_seen {
            return Err("The backup contains a duplicate webhook settings record.");
        }
        state.webhook_seen = true;
        let raw = record
            .optional_text("settings")
            .map_err(|_| "The backup webhook settings record is invalid.")?
            .ok_or("The backup webhook settings record is invalid.")?;
        // Bound the JSON before parsing: stored settings are small by design.
        if raw.len() > 64 * 1024 {
            return Err("The backup webhook settings record is invalid.");
        }
        let mut settings: crate::infra::db::webhooks::WebhookSettings =
            serde_json::from_str(raw)
                .map_err(|_| "The backup webhook settings record is invalid.")?;
        // Encrypted backups carry the URL in a separate ciphertext field that
        // the destination master key owns; validate the shaped JSON and, when
        // a legacy plaintext URL is present, enforce destination policy on it.
        // The snapshot flag is never trusted.
        let encrypted = record
            .optional_bytes("url_secret")
            .map_err(|_| "The backup webhook settings record is invalid.")?
            .is_some();
        if encrypted {
            if settings.url.is_empty() {
                // Encrypted form stores only the marker; URL policy was
                // enforced at save time on the source machine with the same
                // master key, and delivery re-validates under destination
                // policy. Require the marker shape.
                settings.url = crate::infra::db::webhooks::MASKED_URL.to_owned();
            }
            settings.url_secret_present = true;
        } else if let Some(rest) = settings.url.strip_prefix("legacy-plaintext:") {
            settings.url = rest.to_owned();
        }
        settings.allow_local_snapshot = allow_private_provider_urls;
        if settings.url == crate::infra::db::webhooks::MASKED_URL && encrypted {
            // Valid shape; destination delivery re-validates the decrypted URL.
        } else {
            settings
                .validate(allow_private_provider_urls)
                .map_err(|_| "The backup webhook URL is not allowed on this machine.")?;
        }
        return Ok(());
    }
    if let Some(rest) = entry.key.strip_prefix("budget-alert/") {
        // Validate shape but mark for removal on restore: pre-seeded markers
        // must not suppress alerts. Record must be a bare sent=true marker.
        let (key_id, stage) = rest
            .rsplit_once('/')
            .ok_or("A budget alert marker in the backup is invalid.")?;
        if key_id.is_empty()
            || key_id.len() > 128
            || key_id.bytes().any(|b| b == b'/' || b.is_ascii_control())
            || !matches!(stage, "80" | "100")
        {
            return Err("A budget alert marker in the backup is invalid.");
        }
        let sent = record
            .boolean("sent")
            .map_err(|_| "A budget alert marker in the backup is invalid.")?;
        if !sent {
            return Err("A budget alert marker in the backup is invalid.");
        }
        state.budget_alert_keys.insert(entry.key.clone());
        return Ok(());
    }
    // Unknown integration keys are rejected: the table has exactly two
    // legitimate key families, and anything else is crafted state.
    Err("The backup contains an unsupported integration record.")
}
