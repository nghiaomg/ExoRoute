use super::*;
use crate::support::test_support::TestDatabase;
use axum::{
    body::Body,
    http::{Request, StatusCode},
    response::Response,
};
use std::{sync::Arc, time::Duration};
use tokio::{io::AsyncWriteExt, sync::Notify};
use tower::ServiceExt;

fn bind_test_config(bind: std::net::SocketAddr) -> Config {
    let mut config = Config {
        app_dir: std::path::PathBuf::new(),
        bind,
        data_dir: std::path::PathBuf::new(),
        database_path: std::path::PathBuf::new(),
        backup_dir: std::path::PathBuf::new(),
        admin_key: Some("a-strong-admin-password-for-tests".to_owned()),
        master_key: None,
        allow_private_provider_urls: false,
        trust_proxy_headers: false,
        allowed_hosts: Vec::new(),
        mcp_enabled: false,
        connect_timeout: std::time::Duration::from_secs(1),
        request_timeout: std::time::Duration::from_secs(1),
        stream_idle_timeout: std::time::Duration::from_secs(1),
        circuit_breaker_enabled: true,
        circuit_breaker_threshold: 5,
        circuit_breaker_cooldown: std::time::Duration::from_secs(1),
    };
    config.database_path = std::path::PathBuf::from("test.sqlite3");
    config
}

#[test]
fn service_listener_accepts_only_ipv4_and_ipv6_loopback() {
    use std::net::{IpAddr, Ipv4Addr, SocketAddr};
    assert!(
        ensure_supported_bind(&bind_test_config(SocketAddr::new(
            IpAddr::V4(Ipv4Addr::LOCALHOST),
            8686
        )))
        .is_ok()
    );
    assert!(
        ensure_supported_bind(&bind_test_config(SocketAddr::new(
            IpAddr::V6(std::net::Ipv6Addr::LOCALHOST),
            8686
        )))
        .is_ok()
    );
    assert!(
        ensure_supported_bind(&bind_test_config(SocketAddr::new(
            IpAddr::V4(Ipv4Addr::UNSPECIFIED),
            8686
        )))
        .is_err()
    );
    assert!(
        ensure_supported_bind(&bind_test_config(SocketAddr::new(
            IpAddr::V4(Ipv4Addr::new(192, 168, 1, 10)),
            8686
        )))
        .is_err()
    );
    assert!(
        ensure_supported_bind(&bind_test_config(SocketAddr::new(
            IpAddr::V6(std::net::Ipv6Addr::UNSPECIFIED),
            8686
        )))
        .is_err()
    );
    assert!(
        ensure_supported_bind(&bind_test_config(SocketAddr::new(
            IpAddr::V6(std::net::Ipv6Addr::new(0x2001, 0xdb8, 0, 0, 0, 0, 0, 1)),
            8686
        )))
        .is_err()
    );
}

#[tokio::test]
async fn health_and_readiness_work_with_initialized_storage() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let app = router(state);

    for path in ["/health", "/ready", "/health/ready"] {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(path)
                    .body(Body::empty())
                    .expect("health request"),
            )
            .await
            .expect("health response");
        assert_eq!(response.status(), StatusCode::OK, "{path}");
        let body = axum::body::to_bytes(response.into_body(), 4096)
            .await
            .expect("health body");
        let payload: serde_json::Value =
            serde_json::from_slice(&body).expect("health payload is JSON");
        assert_eq!(
            payload.get("version").and_then(serde_json::Value::as_str),
            Some(env!("CARGO_PKG_VERSION")),
            "{path} reports the package version",
        );
    }
}

#[tokio::test]
async fn server_shutdown_is_bounded_when_an_active_request_never_finishes() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("test listener");
    let address = listener.local_addr().expect("test listener address");
    let request_started = Arc::new(Notify::new());
    let handler_started = request_started.clone();
    let app = Router::new().route(
        "/hang",
        get(move || {
            let handler_started = handler_started.clone();
            async move {
                handler_started.notify_one();
                std::future::pending::<Response>().await
            }
        }),
    );
    let (signal_sender, signal_receiver) = tokio::sync::oneshot::channel();
    let server = tokio::spawn(serve_with_shutdown_signal(
        listener,
        app,
        state.clone(),
        async move {
            let _ = signal_receiver.await;
        },
    ));
    let mut client = tokio::net::TcpStream::connect(address)
        .await
        .expect("connect to test server");
    client
        .write_all(b"GET /hang HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n")
        .await
        .expect("send hanging request");
    tokio::time::timeout(Duration::from_secs(1), request_started.notified())
        .await
        .expect("request reached the test handler");

    signal_sender.send(()).expect("send shutdown signal");
    let result = tokio::time::timeout(
        SERVER_SHUTDOWN_GRACE_PERIOD + Duration::from_secs(1),
        server,
    )
    .await
    .expect("server shutdown deadline")
    .expect("server task result");
    assert!(result.is_ok());
}

#[tokio::test]
async fn anonymous_session_bootstrap_does_not_exhaust_the_login_rate_limit() {
    let database = TestDatabase::open().await;
    let state = AppState::new(database.config(), database.db.clone());
    let app = router(state.clone());

    for _ in 0..8 {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/admin/auth/refresh")
                    .header("host", "localhost:8686")
                    .header("origin", "http://localhost:8686")
                    .header("sec-fetch-site", "same-origin")
                    .body(Body::empty())
                    .expect("anonymous refresh request"),
            )
            .await
            .expect("anonymous refresh response");
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    assert_eq!(state.admin.admin_login_limiter.entry_count(), 0);
    assert_eq!(state.admin.admin_refresh_limiter.entry_count(), 0);
}

#[tokio::test]
async fn gateway_accepts_json_above_axum_default_body_limit() {
    let database = TestDatabase::open().await;
    let token = "body-limit-test-client-key";
    crate::support::test_support::seed_api_key(
        &database.db,
        "body-limit-test-key",
        "Body limit test",
        token,
    )
    .await
    .expect("seed gateway key");
    let state = AppState::new(
        bind_test_config(database.config().bind),
        database.db.clone(),
    );
    let app = router(state);
    let mut body = String::from(r#"{"messages":[],"padding":""#);
    body.push_str(&"x".repeat(3 * 1024 * 1024));
    body.push_str(r#""}"#);
    let response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/v1/chat/completions")
                .header("content-type", "application/json")
                .header("authorization", format!("Bearer {token}"))
                .body(Body::from(body))
                .expect("large gateway request"),
        )
        .await
        .expect("gateway response");

    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn gateway_rate_limit_returns_retry_after_and_updates_usage_in_storage() {
    let database = TestDatabase::open().await;
    let token = "rate-limit-test-client-key";
    crate::support::test_support::seed_api_key(
        &database.db,
        "rate-limit-test-key",
        "Rate limit test",
        token,
    )
    .await
    .expect("seed gateway key");
    let state = AppState::new(
        bind_test_config(database.config().bind),
        database.db.clone(),
    );
    let mut settings = state.operational_settings().settings;
    settings.gateway_key_capacity = 1;
    settings.gateway_key_refill_tokens = 1;
    settings.gateway_key_refill_interval = std::time::Duration::from_secs(60);
    state.apply_operational_settings(OperationalSettingsRecord {
        settings,
        revision: 1,
        overridden: true,
    });
    let app = router(state.clone());

    let first = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/v1/models")
                .header("authorization", format!("Bearer {token}"))
                .body(Body::empty())
                .expect("first gateway request"),
        )
        .await
        .expect("first gateway response");
    assert_eq!(first.status(), StatusCode::OK);
    assert_eq!(first.headers()["x-ratelimit-limit"], "1");
    assert_eq!(first.headers()["x-ratelimit-remaining"], "0");
    let limited = app
        .oneshot(
            Request::builder()
                .uri("/v1/models")
                .header("authorization", format!("Bearer {token}"))
                .body(Body::empty())
                .expect("second gateway request"),
        )
        .await
        .expect("second gateway response");
    assert_eq!(limited.status(), StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(limited.headers()["retry-after"], "60");
    assert_eq!(limited.headers()["x-ratelimit-remaining"], "0");

    state.telemetry().flush().await.expect("flush usage");
    let request_count = database
        .db
        .read(|transaction| {
            transaction
                .get::<crate::infra::storage::Record>(
                    crate::infra::storage::Table::ApiKeys,
                    "rate-limit-test-key",
                )?
                .ok_or(crate::infra::storage::StorageError::NotFound)?
                .integer("request_count")
        })
        .await
        .expect("read key usage");
    assert_eq!(request_count, 1);
}

mod cli {
    #[cfg(unix)]
    use crate::app::cli::default_pid_file;
    use crate::app::cli::{Cli, Command, parse};

    fn parse_args(args: &[&str]) -> Cli {
        parse(args.iter().map(|arg| arg.to_string())).expect("arguments parse")
    }

    fn parse_error(args: &[&str]) -> String {
        parse(args.iter().map(|arg| arg.to_string())).expect_err("arguments are rejected")
    }

    #[test]
    fn defaults_to_serve() {
        assert_eq!(parse_args(&[]).command, Command::Serve);
    }

    #[test]
    fn accepts_commands_as_positional_or_flags() {
        for args in [&["serve"][..], &["check"][..], &["--check"][..]] {
            let expected = if args[0].contains("check") {
                Command::Check
            } else {
                Command::Serve
            };
            assert_eq!(parse_args(args).command, expected);
        }
        for args in [&["version"][..], &["--version"][..], &["-V"][..]] {
            assert_eq!(parse_args(args).command, Command::Version);
        }
        for args in [&["--help"][..], &["-h"][..]] {
            assert_eq!(parse_args(args).command, Command::Help);
        }
    }

    #[test]
    fn rejects_conflicting_commands() {
        assert!(parse_error(&["check", "version"]).contains("only one"));
    }

    #[test]
    fn maps_flags_to_environment_overrides() {
        let cli = parse_args(&[
            "--host",
            "127.0.0.2",
            "--port=9000",
            "--data-dir",
            "/tmp/exoroute-data",
            "--database",
            "/tmp/exoroute.sqlite3",
            "--log-level",
            "debug",
            "--trust-proxy-headers",
            "--allow-private-provider-urls",
        ]);
        assert_eq!(
            cli.overrides,
            vec![
                ("EXOROUTE_HOST", "127.0.0.2".to_owned()),
                ("EXOROUTE_PORT", "9000".to_owned()),
                ("EXOROUTE_DATA_DIR", "/tmp/exoroute-data".to_owned()),
                ("EXOROUTE_DATABASE_PATH", "/tmp/exoroute.sqlite3".to_owned()),
                ("RUST_LOG", "debug".to_owned()),
                ("EXOROUTE_TRUST_PROXY_HEADERS", "true".to_owned()),
                ("EXOROUTE_ALLOW_PRIVATE_PROVIDER_URLS", "true".to_owned()),
            ]
        );
    }

    #[test]
    fn maps_short_flag_aliases_to_environment_overrides() {
        let cli = parse_args(&[
            "-H",
            "127.0.0.2",
            "-p=9000",
            "-D",
            "/tmp/exoroute-data",
            "-b",
            "/tmp/exoroute.sqlite3",
            "-l",
            "debug",
            "-t",
            "-a",
        ]);
        assert_eq!(
            cli.overrides,
            vec![
                ("EXOROUTE_HOST", "127.0.0.2".to_owned()),
                ("EXOROUTE_PORT", "9000".to_owned()),
                ("EXOROUTE_DATA_DIR", "/tmp/exoroute-data".to_owned()),
                ("EXOROUTE_DATABASE_PATH", "/tmp/exoroute.sqlite3".to_owned()),
                ("RUST_LOG", "debug".to_owned()),
                ("EXOROUTE_TRUST_PROXY_HEADERS", "true".to_owned()),
                ("EXOROUTE_ALLOW_PRIVATE_PROVIDER_URLS", "true".to_owned()),
            ]
        );
        assert_eq!(parse_args(&["-c"]).command, Command::Check);
    }

    #[test]
    fn rejects_a_bad_port() {
        assert!(parse_error(&["--port", "not-a-port"]).contains("--port"));
        assert!(parse_error(&["--port"]).contains("requires a value"));
    }

    #[cfg(not(unix))]
    #[test]
    fn detach_is_rejected_where_unix_detach_is_unavailable() {
        assert!(parse_error(&["-d"]).contains("only supported on Unix"));
    }

    #[cfg(unix)]
    #[test]
    fn detach_requires_serve_and_pid_file_requires_detach() {
        let cli = parse_args(&["--detach", "--pid-file", "/tmp/exoroute.pid"]);
        assert!(cli.detach);
        assert!(!cli.pid_file_is_default);
        assert_eq!(
            cli.pid_file.as_deref(),
            Some(std::path::Path::new("/tmp/exoroute.pid"))
        );
        assert!(parse_error(&["--detach", "check"]).contains("serve"));
        assert!(parse_error(&["--pid-file", "/tmp/exoroute.pid"]).contains("--detach"));
        assert!(parse_error(&["-d", "version"]).contains("serve"));
        assert!(parse_error(&["-P", "/tmp/exoroute.pid"]).contains("--detach"));
    }

    #[cfg(unix)]
    #[test]
    fn detach_defaults_the_pid_file_into_the_app_dir() {
        let cli = parse_args(&["-d"]);
        assert!(cli.detach);
        assert!(cli.pid_file_is_default);
        assert_eq!(
            cli.pid_file.as_deref(),
            Some(default_pid_file().expect("home directory").as_path())
        );
    }

    #[cfg(unix)]
    #[test]
    fn pid_file_value_is_optional() {
        let short = parse_args(&["-d", "-P"]);
        assert!(short.pid_file_is_default);
        assert_eq!(
            short.pid_file.as_deref(),
            Some(default_pid_file().expect("home directory").as_path())
        );

        let custom = parse_args(&["--detach", "-P", "/tmp/custom.pid"]);
        assert!(!custom.pid_file_is_default);
        assert_eq!(
            custom.pid_file.as_deref(),
            Some(std::path::Path::new("/tmp/custom.pid"))
        );

        let inline = parse_args(&["-d", "--pid-file=/tmp/inline.pid"]);
        assert!(!inline.pid_file_is_default);
        assert_eq!(
            inline.pid_file.as_deref(),
            Some(std::path::Path::new("/tmp/inline.pid"))
        );
    }

    #[test]
    fn rejects_unknown_arguments() {
        assert!(parse_error(&["--nope"]).contains("unknown argument"));
    }
}

#[cfg(unix)]
mod instance {
    use crate::app::instance::claim;
    use std::net::SocketAddr;
    use std::os::unix::process::CommandExt;

    fn test_dir() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("exoroute-instance-{}", uuid::Uuid::new_v4()));
        crate::config::ensure_private_dir(&dir).expect("private test dir");
        dir
    }

    #[tokio::test]
    async fn a_stale_pid_file_is_replaced_and_removed_on_drop() {
        let dir = test_dir();
        let bind: SocketAddr = "127.0.0.1:1".parse().expect("addr");
        let pid_file = dir.join("exoroute-1.pid");
        let mut dead = std::process::Command::new("true").spawn().expect("spawn");
        let dead_pid = dead.id();
        dead.wait().expect("wait");
        std::fs::write(&pid_file, dead_pid.to_string()).expect("write stale pid");

        let guard = claim(bind, &dir).await.expect("claims the port");
        assert_eq!(
            std::fs::read_to_string(&pid_file).expect("pid").trim(),
            std::process::id().to_string()
        );
        drop(guard);
        assert!(!pid_file.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_foreign_process_is_never_killed() {
        use std::{
            io::{BufRead, BufReader, Write},
            process::{Command, Stdio},
        };

        let dir = test_dir();
        let bind: SocketAddr = "127.0.0.1:2".parse().expect("addr");
        let pid_file = dir.join("exoroute-2.pid");
        let mut child = Command::new("cat")
            .arg0("cat")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("spawn foreign process");
        let mut input = child.stdin.take().expect("child input");
        let mut output = BufReader::new(child.stdout.take().expect("child output"));
        writeln!(input, "ready").expect("send readiness probe");
        let mut ready = String::new();
        output.read_line(&mut ready).expect("read readiness reply");
        assert_eq!(ready, "ready\n");

        std::fs::write(&pid_file, child.id().to_string()).expect("write pid");
        let claim_result = claim(bind, &dir).await;
        let child_still_running = child.try_wait().expect("status").is_none();

        drop(input);
        child.wait().expect("reap foreign process");
        let _ = std::fs::remove_dir_all(&dir);

        let error = claim_result.expect_err("foreign process is rejected");
        assert!(error.to_string().contains("not ExoRoute"));
        assert!(child_still_running, "foreign process still runs");
    }

    #[tokio::test]
    async fn different_ports_keep_separate_owners() {
        let dir = test_dir();
        let first = claim("127.0.0.1:4".parse().expect("addr"), &dir)
            .await
            .expect("first port");
        let second = claim("127.0.0.1:5".parse().expect("addr"), &dir)
            .await
            .expect("second port");
        assert!(dir.join("exoroute-4.pid").exists());
        assert!(dir.join("exoroute-5.pid").exists());
        drop(first);
        drop(second);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_recorded_exoroute_process_is_replaced() {
        let dir = test_dir();
        let bind: SocketAddr = "127.0.0.1:3".parse().expect("addr");
        let pid_file = dir.join("exoroute-3.pid");
        let fake = dir.join("exoroute");
        std::os::unix::fs::symlink("/bin/sleep", &fake).expect("symlink");
        let mut child = std::process::Command::new(&fake)
            .arg0("exoroute")
            .arg("30")
            .spawn()
            .expect("spawn");
        std::fs::write(&pid_file, child.id().to_string()).expect("write pid");
        wait_until_process_is_identifiable(child.id());

        let guard = claim(bind, &dir).await.expect("takes over the port");
        assert!(!child.wait().expect("wait").success());
        assert_eq!(
            std::fs::read_to_string(&pid_file).expect("pid").trim(),
            std::process::id().to_string()
        );
        drop(guard);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// `spawn` returns before the child execs, so its command line can briefly
    /// be unreadable or still name the test binary. Wait for the exec'd name.
    fn wait_until_process_is_identifiable(pid: u32) {
        #[cfg(target_os = "linux")]
        {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
            while std::time::Instant::now() < deadline {
                let cmdline = std::fs::read(format!("/proc/{pid}/cmdline")).unwrap_or_default();
                if String::from_utf8_lossy(&cmdline).contains("exoroute") {
                    return;
                }
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
        }
        #[cfg(not(target_os = "linux"))]
        {
            let _ = pid;
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
    }
}

#[tokio::test]
async fn host_allowlist_refuses_unknown_hosts_and_names_the_setting() {
    use tower::ServiceExt;
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.allowed_hosts = vec!["admin.example.test".to_owned()];
    let state = AppState::new(config, database.db.clone());
    let health = |host: &str| {
        axum::http::Request::builder()
            .uri("/health")
            .header("host", host)
            .body(axum::body::Body::empty())
            .expect("health request")
    };

    for host in ["localhost:8686", "127.0.0.1:8686", "admin.example.test"] {
        let response = router(state.clone())
            .oneshot(health(host))
            .await
            .expect("response");
        assert_eq!(response.status(), axum::http::StatusCode::OK, "{host}");
    }

    let refused = router(state.clone())
        .oneshot(health("rebind.example.net:8686"))
        .await
        .expect("refused response");
    assert_eq!(
        refused.status(),
        axum::http::StatusCode::MISDIRECTED_REQUEST
    );
    let body = axum::body::to_bytes(refused.into_body(), 64 * 1024)
        .await
        .expect("body");
    let text = String::from_utf8_lossy(&body);
    assert!(text.contains("EXOROUTE_ALLOWED_HOSTS"), "{text}");
    assert!(
        !text.contains("rebind.example.net"),
        "the host is not echoed: {text}"
    );
}
