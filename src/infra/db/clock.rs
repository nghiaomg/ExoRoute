//! Clock readings as database records store them.

use crate::infra::storage::StorageError;
use crate::support::clock::{Clock as _, system_clock, unix_minutes};
use std::time::Duration;

pub fn utc_timestamp_now() -> Result<String, StorageError> {
    system_clock()
        .utc_timestamp_now()
        .ok_or_else(|| StorageError::Invalid("system clock is before the Unix epoch".to_owned()))
}

pub fn utc_timestamp_before(duration: Duration) -> Result<String, StorageError> {
    system_clock()
        .utc_timestamp_before(duration)
        .ok_or_else(|| StorageError::Invalid("system clock is before the Unix epoch".to_owned()))
}

pub(super) fn unix_minute_now() -> Result<i64, StorageError> {
    Ok(unix_minutes())
}
