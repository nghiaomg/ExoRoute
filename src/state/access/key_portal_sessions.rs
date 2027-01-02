//! Key-portal session revocation on `AppState`: bounded in-memory nonce
//! cache plus the durable database mirror. Moved out of `state/mod.rs` along
//! the key-portal boundary; methods only touch the revoked-session set
//! owned by `AdminRuntime` and its database.

use super::AppState;

impl AppState {}
