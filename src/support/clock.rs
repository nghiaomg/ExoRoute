//! The one time source. Code with an injected [`Clock`] uses it; everything else
//! goes through the free functions, which read [`SystemClock`].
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
        Some(crate::support::calendar::format_utc_timestamp(s as u64))
    }
    fn utc_timestamp_before(&self, duration: Duration) -> Option<String> {
        let s = self.now_unix_seconds().max(0) as u64;
        Some(crate::support::calendar::format_utc_timestamp(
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
pub(crate) fn now_instant() -> Instant {
    system_clock().now_instant()
}
pub(crate) fn tokio_now() -> tokio::time::Instant {
    tokio::time::Instant::now()
}
pub(crate) fn tokio_deadline_after(duration: Duration) -> tokio::time::Instant {
    tokio_now() + duration
}
