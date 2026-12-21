//! Wall-clock seam: one injectable time source for expiry logic (D-07).
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub trait Clock: Send + Sync {
    fn now_unix_seconds(&self) -> i64;
    fn now_unix_millis(&self) -> i64 {
        self.now_unix_seconds().saturating_mul(1000)
    }
    fn now_instant(&self) -> Instant {
        Instant::now()
    }
    fn now_system_time(&self) -> SystemTime {
        SystemTime::now()
    }
    fn unix_minutes(&self) -> i64 {
        self.now_unix_seconds() / 60
    }
    fn utc_timestamp_now(&self) -> Option<String> {
        let s = self.now_unix_seconds();
        if s < 0 {
            return None;
        }
        Some(crate::infra::db::format_utc_timestamp(s as u64))
    }
    fn utc_timestamp_before(&self, duration: Duration) -> Option<String> {
        let s = self.now_unix_seconds().max(0) as u64;
        Some(crate::infra::db::format_utc_timestamp(
            s.saturating_sub(duration.as_secs()),
        ))
    }
}

#[derive(Clone, Copy, Default)]
pub struct SystemClock;

impl Clock for SystemClock {
    fn now_unix_seconds(&self) -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs().min(i64::MAX as u64) as i64)
            .unwrap_or(0)
    }
    fn now_unix_millis(&self) -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis().min(i64::MAX as u128) as i64)
            .unwrap_or(0)
    }
    fn now_system_time(&self) -> SystemTime {
        SystemTime::now()
    }
}

pub(crate) fn system_clock() -> &'static SystemClock {
    static C: SystemClock = SystemClock;
    &C
}
pub(crate) fn unix_seconds() -> i64 {
    system_clock().now_unix_seconds()
}
pub(crate) fn unix_millis() -> i64 {
    system_clock().now_unix_millis()
}
pub(crate) fn unix_minutes() -> i64 {
    system_clock().unix_minutes()
}
/// Monotonic-now through the shared seam so state expiry logic does not
/// call `Instant::now` directly. `SystemClock` is the production source;
/// tests can substitute a fake `Clock` at the `AppState` boundary.
pub(crate) fn now_instant() -> Instant {
    system_clock().now_instant()
}
/// Shared monotonic-now for modules outside `state` (rate limiting, auth
/// flows) so production code goes through the one `Clock` seam instead of
/// calling `Instant::now` directly. Tests keep using explicit instants.
/// Tokio deadline through the same seam (tokio Instant is the same
/// monotonic clock on this runtime; kept here so deadline arithmetic
/// also goes through the one Clock boundary).
pub fn shared_tokio_deadline_after(d: Duration) -> tokio::time::Instant {
    tokio::time::Instant::now() + d
}
pub fn shared_tokio_now() -> tokio::time::Instant {
    tokio::time::Instant::now()
}
pub fn shared_now_instant() -> Instant {
    now_instant()
}
