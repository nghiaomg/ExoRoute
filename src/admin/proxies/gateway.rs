//! Proxy endpoint expansion now lives in infra::db::proxies (shared with
//! the gateway); this module re-exports it for admin callers.

pub(crate) use crate::infra::db::proxies::{
    ProxyEndpointConfig, ProxyEndpointGroup, load_proxy_endpoint_configs,
};
