use axum::{
    body::Body,
    http::{HeaderName, HeaderValue, StatusCode, Uri, header},
    response::{IntoResponse, Response},
};
use base64::Engine;
use rust_embed::RustEmbed;
use sha2::{Digest, Sha256};
use std::sync::LazyLock;

// Make Cargo rebuild the RustEmbed snapshot whenever the frontend build changes.
const _: &str = env!("EXOROUTE_DASHBOARD_ASSET_DIGEST");

#[derive(RustEmbed)]
#[folder = "web/dist/"]
struct DashboardAssets;

/// Content-Security-Policy for every dashboard response. The one inline
/// script in `index.html` is allowed by its SHA-256 hash, computed from the
/// embedded file, so no `unsafe-inline` is needed for scripts.
static DASHBOARD_CSP: LazyLock<String> = LazyLock::new(|| {
    let script_source = match inline_script_hash() {
        Some(hash) => format!("'self' {hash}"),
        None => "'self'".to_owned(),
    };
    format!(
        "default-src 'self'; script-src {script_source}; style-src 'self' 'unsafe-inline'; \
         img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; \
         object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    )
});

/// `'sha256-…'` for the body of the first bare `<script>` in `index.html`.
fn inline_script_hash() -> Option<String> {
    let index = DashboardAssets::get("index.html")?;
    let html = std::str::from_utf8(&index.data).ok()?;
    let start = html.find("<script>")? + "<script>".len();
    let end = start + html[start..].find("</script>")?;
    let digest = Sha256::digest(&html.as_bytes()[start..end]);
    Some(format!(
        "'sha256-{}'",
        base64::engine::general_purpose::STANDARD.encode(digest)
    ))
}

pub async fn serve(uri: Uri) -> Response {
    let requested = uri.path().trim_start_matches('/');
    if requested == "v1"
        || requested.starts_with("v1/")
        || requested == "v1beta"
        || requested.starts_with("v1beta/")
        || requested == "api"
        || requested.starts_with("api/")
    {
        return (
            StatusCode::NOT_FOUND,
            axum::Json(serde_json::json!({"error":{"message":"API endpoint not found"}})),
        )
            .into_response();
    }
    let resolved_path = if DashboardAssets::get(requested).is_some() {
        requested
    } else if requested.is_empty() || !requested.starts_with("assets/") {
        "index.html"
    } else {
        requested
    };
    let asset = DashboardAssets::get(resolved_path);
    let Some(asset) = asset else {
        return (
            StatusCode::NOT_FOUND,
            "Dashboard assets are missing. Build the web project first.",
        )
            .into_response();
    };
    let content_type = mime_guess::from_path(resolved_path)
        .first_or_octet_stream()
        .essence_str()
        .to_owned();
    let mut response = Response::new(Body::from(asset.data.into_owned()));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(&content_type)
            .unwrap_or_else(|_| HeaderValue::from_static("application/octet-stream")),
    );
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(if requested.trim_end_matches('/') == "callback" {
            "no-store"
        } else if resolved_path.starts_with("assets/") {
            "public, max-age=31536000, immutable"
        } else {
            "no-cache"
        }),
    );
    response.headers_mut().insert(
        HeaderName::from_static("referrer-policy"),
        HeaderValue::from_static("no-referrer"),
    );
    response.headers_mut().insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_str(&DASHBOARD_CSP).unwrap_or_else(|_| {
            HeaderValue::from_static("default-src 'self'; frame-ancestors 'none'")
        }),
    );
    response.headers_mut().insert(
        HeaderName::from_static("x-frame-options"),
        HeaderValue::from_static("DENY"),
    );
    response.headers_mut().insert(
        HeaderName::from_static("x-content-type-options"),
        HeaderValue::from_static("nosniff"),
    );
    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;

    #[tokio::test]
    async fn dashboard_pages_send_csp_framing_and_sniffing_headers() {
        let response = serve("/".parse().expect("uri")).await;
        assert_eq!(response.status(), StatusCode::OK);
        let csp = response
            .headers()
            .get(header::CONTENT_SECURITY_POLICY)
            .and_then(|value| value.to_str().ok())
            .expect("CSP header")
            .to_owned();
        assert!(csp.contains("script-src 'self' 'sha256-"), "{csp}");
        assert!(!csp.contains("script-src 'self' 'unsafe-inline'"), "{csp}");
        assert!(csp.contains("frame-ancestors 'none'"), "{csp}");
        assert_eq!(response.headers()["x-frame-options"], "DENY");
        assert_eq!(response.headers()["x-content-type-options"], "nosniff");
        let body = to_bytes(response.into_body(), 4 * 1024 * 1024)
            .await
            .expect("body");
        assert!(!body.is_empty());
    }

    #[test]
    fn the_inline_script_hash_matches_the_embedded_bootstrap_script() {
        let hash = inline_script_hash().expect("index.html has one bare inline script");
        assert!(
            hash.starts_with("'sha256-") && hash.ends_with('\''),
            "{hash}"
        );
    }
}
