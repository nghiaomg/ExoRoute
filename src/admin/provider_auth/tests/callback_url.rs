use super::super::{
    MAX_PROVIDER_AUTH_CALLBACK_URL_BYTES, parse_provider_auth_callback_url,
    validate_provider_auth_redirect_uri,
};

#[test]
fn parses_the_fixed_loopback_callback_and_decodes_form_query_values() {
    let parsed = parse_provider_auth_callback_url(
        "http://localhost:1455/auth/callback?code=code%2Bvalue&scope=openid+profile&state=state_value",
    )
    .expect("well-formed localhost callback parses");
    assert_eq!(parsed.code, "code+value");
    assert_eq!(parsed.state.as_deref(), Some("state_value"));
}

#[test]
fn parses_a_secure_dashboard_callback_url() {
    let parsed = parse_provider_auth_callback_url(
        "https://exo.example/callback?code=example-code&state=state_value",
    )
    .expect("well-formed HTTPS dashboard callback parses");
    assert_eq!(parsed.code, "example-code");
    assert_eq!(parsed.state.as_deref(), Some("state_value"));
}

#[test]
fn parses_a_loopback_dashboard_callback_on_the_dashboard_port() {
    let parsed = parse_provider_auth_callback_url(
        "http://localhost:8686/callback?code=example-code&state=state_value",
    )
    .expect("well-formed loopback dashboard callback parses");
    assert_eq!(parsed.code, "example-code");
    assert_eq!(parsed.state.as_deref(), Some("state_value"));
}

#[test]
fn validates_supported_redirect_origins_without_query_parameters() {
    assert_eq!(
        validate_provider_auth_redirect_uri(" http://localhost:443/callback ").unwrap(),
        "http://localhost:443/callback"
    );
    assert!(validate_provider_auth_redirect_uri("http://localhost:8686/callback?x=1").is_err());
    assert!(validate_provider_auth_redirect_uri("http://example.com/callback").is_err());
    assert!(validate_provider_auth_redirect_uri("https://exo.example/callback").is_ok());
}

#[test]
fn rejects_unsupported_origins_paths_duplicates_and_missing_values() {
    for value in [
        "http://example.com/auth/callback?code=c&state=s",
        "https://exo.example/other?code=c&state=s",
        "https://exo.example/callback?code=c&code=d&state=s",
        "https://exo.example/callback?code=c&state=s&state=t",
        "https://exo.example/callback?code=c",
        "https://exo.example/callback?error=access_denied&state=s",
    ] {
        assert!(parse_provider_auth_callback_url(value).is_err());
    }
}

#[test]
fn accepts_a_loopback_callback_without_state_for_adapter_specific_validation() {
    let parsed = parse_provider_auth_callback_url(
        "http://localhost:1455/auth/callback?code=embedded-token-payload",
    )
    .expect("loopback callback without state parses for adapter validation");
    assert_eq!(parsed.code, "embedded-token-payload");
    assert!(parsed.state.is_none());
}

#[test]
fn rejects_callback_urls_larger_than_the_request_limit() {
    let oversized = format!(
        "http://localhost:1455/auth/callback?code={}&state=s",
        "x".repeat(MAX_PROVIDER_AUTH_CALLBACK_URL_BYTES),
    );
    assert!(parse_provider_auth_callback_url(&oversized).is_err());
}
