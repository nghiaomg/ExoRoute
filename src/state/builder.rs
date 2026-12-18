//! `AppStateBuilder`: fluent assembly of `AppState` from config/db/slices.
//! Moved out of `state/mod.rs` along the construction boundary; the
//! builder only forwards to `AppState::build_with` and owns no runtime state.

use super::{AppState, Clock, SystemClock};
use crate::config::{Config, GatewayResourceLimits, OperationalSettings};
use crate::infra::db::OperationalSettingsRecord;
use crate::infra::storage::Database;
use crate::support::output_styles::OutputStylesSnapshot;
use std::{path::PathBuf, sync::Arc};
#[derive(Default)]
pub struct AppStateBuilder {
    pub config: Option<Config>,
    pub db: Option<Database>,
    pub gateway_resource_limits: Option<GatewayResourceLimits>,
    pub operational_record: Option<OperationalSettingsRecord>,
    pub operational_env_settings: Option<Result<OperationalSettings, String>>,
    pub output_styles_record: Option<OutputStylesSnapshot>,
    pub clock: Option<Arc<dyn Clock>>,
    pub providers_yaml_path: Option<PathBuf>,
}

impl AppStateBuilder {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn config(mut self, config: Config) -> Self {
        self.config = Some(config);
        self
    }
    pub fn db(mut self, db: Database) -> Self {
        self.db = Some(db);
        self
    }
    pub fn gateway_resource_limits(mut self, limits: GatewayResourceLimits) -> Self {
        self.gateway_resource_limits = Some(limits);
        self
    }
    pub fn operational_record(mut self, record: OperationalSettingsRecord) -> Self {
        self.operational_record = Some(record);
        self
    }
    pub fn operational_env(mut self, env: Result<OperationalSettings, String>) -> Self {
        self.operational_env_settings = Some(env);
        self
    }
    pub fn output_styles(mut self, styles: OutputStylesSnapshot) -> Self {
        self.output_styles_record = Some(styles);
        self
    }
    pub fn clock(mut self, clock: Arc<dyn Clock>) -> Self {
        self.clock = Some(clock);
        self
    }
    pub fn providers_yaml_path(mut self, path: PathBuf) -> Self {
        self.providers_yaml_path = Some(path);
        self
    }
    pub fn build(self) -> AppState {
        // Invariant: `build()` is only callable after `config(..)` and
        // `db(..)` setters ran (see `AppState::builder` defaults). Startup
        // wiring always sets both; external input cannot reach this path.
        let config = self.config.expect("AppStateBuilder requires config");
        let db = self.db.expect("AppStateBuilder requires db");
        let operational = self
            .operational_record
            .as_ref()
            .map(|r| r.settings)
            .unwrap_or_else(|| OperationalSettings {
                connect_timeout: config.connect_timeout,
                request_timeout: config.request_timeout,
                stream_idle_timeout: config.stream_idle_timeout,
                circuit_breaker_enabled: config.circuit_breaker_enabled,
                circuit_breaker_threshold: config.circuit_breaker_threshold,
                circuit_breaker_cooldown: config.circuit_breaker_cooldown,
                ..OperationalSettings::default()
            });
        let operational_record = self
            .operational_record
            .unwrap_or(OperationalSettingsRecord {
                settings: operational,
                revision: 0,
                overridden: false,
            });
        let operational_env = self
            .operational_env_settings
            .unwrap_or(Ok(operational_record.settings));
        let limits = self.gateway_resource_limits.unwrap_or_default();
        let styles = self.output_styles_record.unwrap_or_default();
        let providers_yaml_path = self
            .providers_yaml_path
            .unwrap_or_else(|| config.app_dir.join("providers.yaml"));
        AppState::build_with(
            config,
            db,
            limits,
            operational_record,
            operational_env,
            styles,
            self.clock.unwrap_or_else(|| Arc::new(SystemClock)),
            providers_yaml_path,
        )
    }
}
