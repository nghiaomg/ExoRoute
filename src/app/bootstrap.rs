use super::*;
use crate::state::clock::shared_now_instant;

pub(crate) struct LoadedRuntimeSettings {
    gateway_resource_limits: crate::config::GatewayResourceLimits,
    operational_record: OperationalSettingsRecord,
    env_operational: Result<OperationalSettings, String>,
    output_styles: crate::support::output_styles::OutputStylesSnapshot,
}

/// Loads the persisted runtime settings and merges them with the process
/// environment. Database overrides win over `.env` values, which win over
/// built-in defaults.
async fn load_runtime_settings(
    db: &crate::infra::storage::Database,
) -> Result<LoadedRuntimeSettings, std::io::Error> {
    let gateway_resource_limits = crate::infra::db::load_gateway_resource_limits(db)
        .await
        .map_err(std::io::Error::other)?;
    let stored_operational = crate::infra::db::load_operational_settings(db)
        .await
        .map_err(std::io::Error::other)?;
    let output_styles = crate::infra::db::load_output_styles(db)
        .await
        .map_err(std::io::Error::other)?;
    let env_operational = OperationalSettings::from_env();
    let effective_operational = if stored_operational.overridden {
        stored_operational.settings
    } else {
        env_operational
            .as_ref()
            .copied()
            .map_err(|error| std::io::Error::other(error.clone()))?
    };
    let operational_record = OperationalSettingsRecord {
        settings: effective_operational,
        revision: stored_operational.revision,
        overridden: stored_operational.overridden,
    };
    Ok(LoadedRuntimeSettings {
        gateway_resource_limits,
        operational_record,
        env_operational,
        output_styles,
    })
}

/// Ensures an admin credential exists before the gateway can serve traffic.
/// Generates and persists one on first run, and rejects an explicitly empty
/// process-level override.
fn ensure_admin_access(
    config: &mut Config,
    has_database_auth: bool,
    admin_key_was_set_in_process: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    if config.admin_key.is_none() && !has_database_auth {
        if admin_key_was_set_in_process {
            return Err("EXOROUTE_ADMIN_KEY is explicitly empty; configure a non-empty value or remove the environment override.".into());
        }
        let (key, generated) = crate::config::ensure_admin_key(&config.app_dir.join(".env"), None)?;
        config.admin_key = Some(key.clone());
        if generated {
            if std::io::stdout().is_terminal() {
                eprintln!(
                    "\nGenerated initial ExoRoute admin password: {key}\nIt is also stored in {}. Keep it private.\n",
                    config.app_dir.join(".env").display()
                );
            } else {
                println!(
                    "A random ExoRoute admin password was generated and stored in {}.",
                    config.app_dir.join(".env").display()
                );
            }
        }
    }
    if !has_database_auth
        && config
            .admin_key
            .as_deref()
            .map(crate::security::password_policy::password_needs_change)
            .unwrap_or(true)
    {
        tracing::warn!(
            "Legacy or weak admin password is active; gateway traffic stays disabled until it is changed through the admin login."
        );
    }
    Ok(())
}

pub(crate) async fn async_main(
    command: crate::app::cli::Command,
) -> Result<(), Box<dyn std::error::Error>> {
    let startup_started = shared_now_instant();
    if matches!(
        command,
        crate::app::cli::Command::Help | crate::app::cli::Command::Version
    ) {
        return Ok(());
    }

    let app_dir = crate::config::app_dir()?;
    crate::config::initialize_app_dir(&app_dir)?;
    // Derive the catalog path from the validated app_dir, never from a
    // second env read: template creation, both watchers, and AppState's
    // load must all observe the same file even if HOME changes or the
    // process runs with a CWD-relative fallback.
    let providers_yaml_path = app_dir.join("providers.yaml");
    match crate::config::provider_catalog::ensure_providers_yaml_template(&providers_yaml_path) {
        Ok(true) => tracing::info!(
            path = %providers_yaml_path.display(),
            "created starter provider catalog"
        ),
        Ok(false) => {}
        Err(error) => tracing::warn!(
            %error,
            path = %providers_yaml_path.display(),
            "could not create starter provider catalog; continuing with built-in presets"
        ),
    }
    let admin_key_was_set_in_process = std::env::var_os("EXOROUTE_ADMIN_KEY").is_some();
    let master_key_was_set_in_process = std::env::var_os("EXOROUTE_MASTER_KEY").is_some();
    dotenvy::from_path(app_dir.join(".env"))?;
    // ERROR-level events also land in a size-rotated error-logs.txt next to
    // the app data, so diagnostics survive a closed console window. The guard
    // must outlive every log call, so it is held for the whole bootstrap.
    let _error_log_guard = crate::app::error_log::init_tracing(
        &app_dir,
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
    );

    let mut config = Config::from_env_deferred_operational(app_dir)?;
    if master_key_was_set_in_process && config.master_key.is_none() {
        return Err("EXOROUTE_MASTER_KEY is explicitly empty; remove the empty environment override to allow automatic key generation, or configure a stable 32-byte key.".into());
    }
    ensure_supported_bind(&config)?;
    if command == crate::app::cli::Command::Check {
        return check_configuration(config).await;
    }
    // The newest instance owns its port. Takeover precedes the database lock
    // and the listener so the old process releases both before the new one
    // acquires them.
    let _instance = crate::app::instance::claim(config.bind, &config.app_dir).await?;
    crate::config::ensure_private_dir(&config.data_dir)?;
    let _database_lock = crate::infra::db::lock_database(&config.database_path)?;
    let db = crate::infra::db::connect_with_backup_dir(&config.database_path, &config.backup_dir)
        .await?;
    // A new key cannot decrypt credentials written under the old one, so a
    // missing key is generated only when nothing encrypted is stored yet.
    if config.master_key.is_none() && crate::infra::db::has_provider_credentials(&db).await? {
        return Err("provider credentials are stored in the database, but EXOROUTE_MASTER_KEY is not set. Restore the .env file that holds the original key; ExoRoute will not generate a replacement over existing credentials.".into());
    }
    let (master_key, master_key_generated) =
        crate::config::ensure_master_key(&config.app_dir.join(".env"), config.master_key)?;
    config.master_key = Some(master_key);
    if master_key_generated {
        println!(
            "A random EXOROUTE_MASTER_KEY was generated and stored in {}. Keep this file private and preserve the key for backups.",
            config.app_dir.join(".env").display()
        );
    }
    if let Err(error) = crate::admin::cleanup_stale_database_temp_dirs(&config.app_dir) {
        tracing::warn!(%error, "could not remove temporary LMDB backup directories from a previous run");
    }
    if let Err(error) = crate::config::cleanup_stale_env_temp_files(&config.app_dir) {
        tracing::warn!(%error, "could not remove orphaned temporary settings files from a previous run");
    }
    let loaded = load_runtime_settings(&db).await?;
    apply_operational_settings_to_config(&mut config, loaded.operational_record.settings);
    let has_database_auth = crate::infra::db::has_admin_auth(&db).await?;
    ensure_admin_access(&mut config, has_database_auth, admin_key_was_set_in_process)?;
    let retired = crate::admin::providers::retire_unregistered_provider_adapters(&db).await?;
    if retired > 0 {
        tracing::warn!(
            retired,
            "providers with an unregistered adapter were marked for deletion"
        );
    }
    let storage_db = db.clone();
    let state = build_app_state(config, db, loaded);
    tokio::spawn(crate::infra::storage::run_file_watch(
        storage_db.clone(),
        state.shutdown_receiver(),
    ));
    tokio::spawn(crate::infra::storage::run_backup_schedule(
        storage_db,
        state.shutdown_receiver(),
    ));
    tokio::spawn(request_log_retention_worker(state.clone()));
    tokio::spawn(crate::admin::providers::quota_refresh_loop(state.clone()));
    tokio::spawn(crate::admin::providers::provider_deletion_recovery_worker(
        <crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state),
    ));
    // Keep the YAML catalog in sync with on-disk edits without a restart. Both
    // tasks share the AppState watch channel, so the existing shutdown signal
    // stops them together with the HTTP server.
    tokio::spawn(provider_catalog_watch::watch_provider_catalog(
        state.clone(),
        providers_yaml_path.clone(),
        provider_catalog_watch::DEFAULT_WATCH_POLL_INTERVAL,
        state.shutdown_receiver(),
    ));
    tokio::spawn(provider_catalog_watch::terminal_reload_listener(
        state.clone(),
        providers_yaml_path,
        state.shutdown_receiver(),
    ));
    // Register newly published OpenCode models on a background cadence. The
    // first tick happens after readiness, so discovery never blocks boot.
    tokio::spawn(provider_model_sync::provider_model_sync_loop(
        state.clone(),
        provider_model_sync::DEFAULT_MODEL_SYNC_INTERVAL,
        state.shutdown_receiver(),
    ));
    let database_requires_password_change =
        crate::infra::db::admin_password_change_required(state.db()).await?;
    if let Some(required) = database_requires_password_change {
        state
            .admin
            .admin_password_change_required
            .store(required, std::sync::atomic::Ordering::Release);
    }

    let must_change_password = state
        .admin
        .admin_password_change_required
        .load(std::sync::atomic::Ordering::Acquire);
    let addr = state.config().bind;
    let config_ref = state.config().clone();
    let app = router(state.clone());
    let listener = tokio::net::TcpListener::bind(addr).await?;
    #[cfg(windows)]
    crate::config::clear_windows_acl_cache();
    crate::app::banner::print_startup(
        addr,
        startup_started.elapsed(),
        &config_ref,
        must_change_password,
    );
    if addr.ip().is_unspecified() {
        tracing::warn!(
            "Listening on all IPv4 interfaces over plain HTTP; restrict this port to trusted test clients with host and network firewalls."
        );
    }
    let result =
        serve_with_shutdown_signal(listener, app, state.clone(), shutdown_signal(state.clone()))
            .await;
    // `shutdown` bounds its own drain, so the failure it reports names the
    // reason instead of a bare outer-deadline timeout.
    if let Err(error) = state.telemetry().shutdown(TELEMETRY_SHUTDOWN_TIMEOUT).await {
        tracing::warn!(%error, "telemetry did not drain before shutdown");
    }
    // Report in-flight database work before the runtime shutdown deadline can
    // abandon it without leaving any other trace.
    let in_flight_operations = state.db().active_operations();
    if in_flight_operations > 0 {
        tracing::warn!(
            in_flight_operations,
            "database operations were still in flight when the server stopped; the runtime shutdown deadline can abandon them before they commit"
        );
    }
    result?;
    Ok(())
}

pub(crate) async fn check_configuration(config: Config) -> Result<(), Box<dyn std::error::Error>> {
    crate::config::ensure_private_dir(&config.data_dir)?;
    // `check` initializes the schema and prunes logs, so it must obey the same
    // single-process database rule as `serve`.
    let _database_lock = crate::infra::db::lock_database(&config.database_path)?;
    let probe = config
        .data_dir
        .join(format!(".write-check-{}", uuid::Uuid::new_v4()));
    tokio::fs::write(&probe, b"ok").await?;
    tokio::fs::remove_file(&probe).await?;
    println!("✓ Environment configuration");
    println!(
        "✓ ExoRoute settings: {}",
        config.app_dir.join(".env").display()
    );
    println!("✓ Writable data directory: {}", config.data_dir.display());
    let db = crate::infra::db::connect_with_backup_dir(&config.database_path, &config.backup_dir)
        .await?;
    let stored_operational = crate::infra::db::load_operational_settings(&db)
        .await
        .map_err(std::io::Error::other)?;
    let effective_operational = if stored_operational.overridden {
        stored_operational.settings
    } else {
        OperationalSettings::from_env()?
    };
    effective_operational
        .validate()
        .map_err(std::io::Error::other)?;
    println!("✓ Database initialized: {}", config.database_path.display());
    println!(
        "✓ Operational settings validated ({})",
        if stored_operational.overridden {
            "database override"
        } else {
            "environment/default"
        }
    );
    let database_requires_password_change =
        crate::infra::db::admin_password_change_required(&db).await?;
    if config.master_key.is_some() {
        println!("✓ Provider credential encryption key configured");
    } else {
        println!("! EXOROUTE_MASTER_KEY is not set; provider credentials cannot be saved");
    }
    let password_change_required = database_requires_password_change.unwrap_or_else(|| {
        config
            .admin_key
            .as_deref()
            .map(crate::security::password_policy::password_needs_change)
            .unwrap_or(true)
    });
    if !password_change_required {
        println!("✓ Admin authentication configured with a strong password");
    } else {
        println!("! Admin password must be changed before gateway traffic is enabled");
    }
    println!("✓ Listener bind address: {}", config.bind);
    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    drop(listener);
    println!("✓ Bind address is available: {}", config.bind);
    println!("Ready.");
    Ok(())
}

pub(crate) fn apply_operational_settings_to_config(
    config: &mut Config,
    settings: OperationalSettings,
) {
    config.connect_timeout = settings.connect_timeout;
    config.request_timeout = settings.request_timeout;
    config.stream_idle_timeout = settings.stream_idle_timeout;
    config.circuit_breaker_enabled = settings.circuit_breaker_enabled;
    config.circuit_breaker_threshold = settings.circuit_breaker_threshold;
    config.circuit_breaker_cooldown = settings.circuit_breaker_cooldown;
}

pub(crate) fn ensure_supported_bind(config: &Config) -> Result<(), Box<dyn std::error::Error>> {
    let ip = config.bind.ip();
    if ip.is_loopback() {
        return Ok(());
    }
    Err(format!(
        "Unsupported bind address {}. ExoRoute serves plain HTTP and only supports loopback addresses; use a TLS reverse proxy for remote access.",
        config.bind
    )
    .into())
}

/// The single composition root for application state (D-15): the only place
/// `AppState` is fully assembled outside tests. Installs the webhook alert
/// sink so the gateway can emit typed events without importing admin code.
pub(crate) fn build_app_state(
    config: Config,
    db: crate::infra::storage::Database,
    loaded: LoadedRuntimeSettings,
) -> AppState {
    let state = AppState::new_with_runtime_settings(
        config,
        db,
        loaded.gateway_resource_limits,
        loaded.operational_record,
        loaded.env_operational,
        loaded.output_styles,
    );
    state.alerts().set(std::sync::Arc::new(
        crate::infra::db::webhooks::WebhookAlertSink::new(
            <crate::state::GatewayRuntime as axum::extract::FromRef<AppState>>::from_ref(&state),
        ),
    ));
    state
}
