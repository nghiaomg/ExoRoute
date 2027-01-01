//! Host-header allowlist. The listener is loopback-only, so a request reaches
//! ExoRoute through a local proxy or a local client. Refusing unknown `Host`
//! values closes DNS rebinding, where a page on another site is pointed at
//! 127.0.0.1 under its own name.

use axum::http::{HeaderMap, header};

/// Why a request's `Host` header was refused.
#[derive(Debug, PartialEq, Eq)]
pub enum HostRefusal {
    /// More than one `Host` header, which is ambiguous.
    Ambiguous,
    /// A host that is neither loopback nor listed in `EXOROUTE_ALLOWED_HOSTS`.
    NotAllowed,
}

/// Name part of a `Host` value: lowercase, without port or IPv6 brackets.
fn host_name(value: &str) -> Option<String> {
    let value = value.trim();
    if value.is_empty() || value.len() > 512 || value.bytes().any(|byte| byte.is_ascii_control()) {
        return None;
    }
    let name = if let Some(rest) = value.strip_prefix('[') {
        rest.split_once(']')?.0
    } else {
        value.rsplit_once(':').map_or(value, |(name, port)| {
            if port.bytes().all(|byte| byte.is_ascii_digit()) {
                name
            } else {
                value
            }
        })
    };
    Some(name.to_ascii_lowercase())
}

fn is_loopback_name(name: &str) -> bool {
    matches!(name, "localhost" | "127.0.0.1" | "::1")
}

/// Checks the request's `Host` header against loopback and `allowed_hosts`.
/// A request without a `Host` header is not a rebinding vector and passes.
pub fn check_host(headers: &HeaderMap, allowed_hosts: &[String]) -> Result<(), HostRefusal> {
    let mut values = headers.get_all(header::HOST).iter();
    let Some(value) = values.next() else {
        return Ok(());
    };
    if values.next().is_some() {
        return Err(HostRefusal::Ambiguous);
    }
    let name = value
        .to_str()
        .ok()
        .and_then(host_name)
        .ok_or(HostRefusal::NotAllowed)?;
    if is_loopback_name(&name) || allowed_hosts.contains(&name) {
        Ok(())
    } else {
        Err(HostRefusal::NotAllowed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    fn headers(host: &str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, HeaderValue::from_str(host).expect("host"));
        headers
    }

    #[test]
    fn loopback_and_configured_hosts_pass_and_everything_else_is_refused() {
        let allowed = vec!["admin.example.test".to_owned()];
        for host in [
            "localhost:8686",
            "127.0.0.1:8686",
            "[::1]:8686",
            "LOCALHOST",
            "admin.example.test",
            "Admin.Example.Test:443",
        ] {
            assert_eq!(check_host(&headers(host), &allowed), Ok(()), "{host}");
        }
        for host in [
            "evil.example",
            "evil.example:8686",
            "127.0.0.1.evil.example",
            "localhost.evil.example",
        ] {
            assert_eq!(
                check_host(&headers(host), &allowed),
                Err(HostRefusal::NotAllowed),
                "{host}"
            );
        }
    }

    #[test]
    fn a_request_without_host_passes_and_duplicate_hosts_are_ambiguous() {
        assert_eq!(check_host(&HeaderMap::new(), &[]), Ok(()));
        let mut duplicated = headers("localhost:8686");
        duplicated.append(header::HOST, HeaderValue::from_static("evil.example"));
        assert_eq!(check_host(&duplicated, &[]), Err(HostRefusal::Ambiguous));
    }
}
