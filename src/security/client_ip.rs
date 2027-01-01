use axum::{
    extract::connect_info::ConnectInfo,
    http::{HeaderMap, Request},
};
use std::net::{IpAddr, Ipv6Addr, SocketAddr};

/// Resolve the client address for logs and diagnostics: the full address, with
/// IPv4-mapped IPv6 normalized to IPv4.
///
/// Forwarded addresses are accepted only when explicitly enabled and the
/// direct peer is loopback. The TLS proxy must overwrite X-Forwarded-For with
/// exactly one client IP; comma-separated chains are intentionally rejected.
pub fn client_address<B>(request: &Request<B>, trust_proxy_headers: bool) -> String {
    let peer = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ConnectInfo(address)| address.ip());
    client_address_from_headers(peer, request.headers(), trust_proxy_headers)
}

/// The key that per-client quotas count against. An IPv6 client is counted by
/// its /64, because one household or host controls a whole /64; IPv4 and
/// IPv4-mapped addresses are counted individually.
pub fn client_ip<B>(request: &Request<B>, trust_proxy_headers: bool) -> String {
    let peer = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ConnectInfo(address)| address.ip());
    quota_key(resolved_address(
        peer,
        request.headers(),
        trust_proxy_headers,
    ))
}

fn resolved_address(
    peer: Option<IpAddr>,
    headers: &HeaderMap,
    trust_proxy_headers: bool,
) -> Option<IpAddr> {
    if trust_proxy_headers && peer.is_some_and(|address| address.is_loopback()) {
        let forwarded_values = headers.get_all("x-forwarded-for");
        if forwarded_values.iter().count() == 1
            && let Some(forwarded) = forwarded_values
                .iter()
                .next()
                .and_then(|value| value.to_str().ok())
                .and_then(|value| value.parse::<IpAddr>().ok())
        {
            return Some(normalize(forwarded));
        }
    }
    peer.map(normalize)
}

fn normalize(address: IpAddr) -> IpAddr {
    match address {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(IpAddr::V6(v6), IpAddr::V4),
        IpAddr::V4(v4) => IpAddr::V4(v4),
    }
}

fn client_address_from_headers(
    peer: Option<IpAddr>,
    headers: &HeaderMap,
    trust_proxy_headers: bool,
) -> String {
    resolved_address(peer, headers, trust_proxy_headers)
        .map_or_else(|| "unknown-peer".to_owned(), |address| address.to_string())
}

fn quota_key(address: Option<IpAddr>) -> String {
    match address {
        Some(IpAddr::V6(v6)) => {
            let segments = v6.segments();
            let prefix = Ipv6Addr::new(
                segments[0],
                segments[1],
                segments[2],
                segments[3],
                0,
                0,
                0,
                0,
            );
            format!("{prefix}/64")
        }
        Some(IpAddr::V4(v4)) => v4.to_string(),
        None => "unknown-peer".to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn forwarded_address_is_used_only_for_explicitly_trusted_loopback_proxy() {
        let mut headers = HeaderMap::new();
        headers.insert("x-forwarded-for", HeaderValue::from_static("203.0.113.9"));
        let proxy = "127.0.0.1".parse().expect("loopback IP");
        let remote = "198.51.100.7".parse().expect("remote IP");

        assert_eq!(
            client_address_from_headers(Some(proxy), &headers, true),
            "203.0.113.9"
        );
        assert_eq!(
            client_address_from_headers(Some(proxy), &headers, false),
            "127.0.0.1"
        );
        assert_eq!(
            client_address_from_headers(Some(remote), &headers, true),
            "198.51.100.7"
        );
    }

    #[test]
    fn ipv6_clients_are_counted_by_their_slash_64() {
        let peer = |text: &str| Some(text.parse::<IpAddr>().expect("IP"));
        let headers = HeaderMap::new();
        let first = quota_key(resolved_address(peer("2001:db8:1:2::1"), &headers, false));
        let same_network = quota_key(resolved_address(
            peer("2001:db8:1:2:ffff::9"),
            &headers,
            false,
        ));
        let other_network = quota_key(resolved_address(peer("2001:db8:1:3::1"), &headers, false));
        assert_eq!(first, "2001:db8:1:2::/64");
        assert_eq!(first, same_network);
        assert_ne!(first, other_network);
    }

    #[test]
    fn ipv4_mapped_addresses_are_normalized_to_ipv4() {
        let headers = HeaderMap::new();
        let mapped = Some("::ffff:198.51.100.7".parse::<IpAddr>().expect("mapped IP"));
        assert_eq!(
            client_address_from_headers(mapped, &headers, false),
            "198.51.100.7"
        );
        assert_eq!(
            quota_key(resolved_address(mapped, &headers, false)),
            "198.51.100.7"
        );
    }

    #[test]
    fn forwarded_chains_and_invalid_values_fall_back_to_peer() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("203.0.113.9, 127.0.0.1"),
        );
        let proxy = "127.0.0.1".parse().expect("loopback IP");
        assert_eq!(
            client_address_from_headers(Some(proxy), &headers, true),
            "127.0.0.1"
        );
        headers.append("x-forwarded-for", HeaderValue::from_static("198.51.100.12"));
        assert_eq!(
            client_address_from_headers(Some(proxy), &headers, true),
            "127.0.0.1"
        );
        assert_eq!(
            client_address_from_headers(None, &HeaderMap::new(), true),
            "unknown-peer"
        );
    }
}
