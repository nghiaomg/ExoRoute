//! Narrow per-domain store traits implemented on both transaction views.
//!
//! Business layers depend on these traits instead of Database::read/write
//! plus Table:: and get::<T>. Each trait only exposes operations for its
//! own domain, so a caller cannot accidentally touch other tables. The
//! traits are split by domain (provider, route, access); this barrel
//! re-exports every trait and key helper so existing
//! crate::infra::db::stores::* paths keep resolving.

pub(crate) mod access;
pub(crate) mod provider;
pub(crate) mod route;

pub use access::{
    AdminAuthStore, AdminAuthStoreMut, ApiKeyStore, KeyPortalRevocationStore, api_key_index_key,
    api_key_token_index_key,
};
pub use provider::{
    ProviderKeyStoreMut, ProviderModelStore, ProviderReadStore, ProviderStore, ProviderStoreMut,
    ensure_provider_bindable,
};
pub use route::{
    RouteStore, RouteStoreMut, route_name_index_exact_prefix, route_name_index_key,
    route_target_combo_index_key, route_target_combo_index_prefix, route_target_key,
    route_target_prefix, route_target_provider_index_key, route_target_provider_index_prefix,
};

fn hex_component(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len().saturating_mul(2));
    for byte in value.bytes() {
        use std::fmt::Write as _;
        let _ = write!(encoded, "{byte:02x}");
    }
    encoded
}
