//! Shared wall-clock helpers delegating to the injectable `Clock` (D-07).
//! The production implementation lives in `crate::state::clock::SystemClock`;
//! these shims serve code below the state layer (storage codec, telemetry
//! writer) that has no injected clock.

pub(crate) fn unix_seconds() -> i64 {
    crate::state::clock::unix_seconds()
}
pub(crate) fn unix_millis() -> i64 {
    crate::state::clock::unix_millis()
}
pub(crate) fn unix_minutes() -> i64 {
    crate::state::clock::unix_minutes()
}
