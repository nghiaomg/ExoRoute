//! Central field-name constants and typed accessors per domain.
//!
//! Record field names are part of the on-disk format. Keeping them here
//! (instead of string literals at every call site) means a rename is a
//! one-place change and a typo is a compile error, not a corrupt record.

use crate::infra::storage::{Field, Record, StorageError};

// On-disk field-name catalog; see module docs above.
#[allow(dead_code)]
pub mod provider_fields {
    pub const ID: &str = "id";
    pub const NAME: &str = "name";
    pub const BASE_URL: &str = "base_url";
    pub const LOGO_URL: &str = "logo_url";
    pub const MODEL_PREFIX: &str = "model_prefix";
    pub const ADAPTER_ID: &str = "adapter_id";
    pub const ENABLED: &str = "enabled";
    pub const AUTH_TYPE: &str = "auth_type";
    pub const AUTH_HEADER: &str = "auth_header";
    pub const CUSTOM_HEADERS: &str = "custom_headers";
    pub const PREFERRED_PROTOCOL: &str = "preferred_protocol";
    pub const SUPPORTED_PROTOCOLS: &str = "supported_protocols";
    pub const THINKING_MODE: &str = "thinking_mode";
    pub const THINKING_OVERRIDE: &str = "thinking_override";
    pub const KEY_STRATEGY: &str = "key_strategy";
    pub const CREATED_AT: &str = "created_at";
    pub const UPDATED_AT: &str = "updated_at";
    pub const API_KEY_COUNT: &str = "api_key_count";
    pub const INVALID_API_KEY_COUNT: &str = "invalid_api_key_count";
    pub const MODEL_COUNT: &str = "model_count";
    pub const LOCAL_RPM_TARGET: &str = "local_rpm_target";
    pub const PROXY_ID: &str = "proxy_id";
    pub const DELETING: &str = "deleting";
    pub const DELETION_PHASE: &str = "deletion_phase";
    pub const SECRET: &str = "secret";
}

// On-disk field-name catalog; see module docs above.
#[allow(dead_code)]
pub mod provider_api_key_fields {
    pub const ID: &str = "id";
    pub const PROVIDER_ID: &str = "provider_id";
    pub const CREDENTIAL_TYPE: &str = "credential_type";
    pub const NAME: &str = "name";
    pub const SECRET: &str = "secret";
    pub const ENABLED: &str = "enabled";
    pub const INVALID: &str = "invalid";
    pub const INVALIDATED_AT: &str = "invalidated_at";
    pub const LAST_ERROR: &str = "last_error";
    pub const LAST_TEST_PASSED: &str = "last_test_passed";
    pub const LAST_TEST_STATE: &str = "last_test_state";
    pub const LAST_TEST_STATUS: &str = "last_test_status";
    pub const LAST_TESTED_AT: &str = "last_tested_at";
    pub const LAST_USED_AT: &str = "last_used_at";
    pub const CREATED_AT: &str = "created_at";
    pub const ORDER_POSITION: &str = "order_position";
    pub const OAUTH_ACCOUNT_IDENTITY: &str = "oauth_account_identity";
    pub const USAGE_BUDGET_5H_MICROS: &str = "usage_budget_5h_micros";
    pub const USAGE_BUDGET_7D_MICROS: &str = "usage_budget_7d_micros";
    pub const USAGE_BUDGET_30D_MICROS: &str = "usage_budget_30d_micros";
}

// On-disk field-name catalog; see module docs above.
#[allow(dead_code)]
pub mod provider_model_fields {
    pub const PROVIDER_ID: &str = "provider_id";
    pub const MODEL: &str = "model";
    pub const UPSTREAM_PROTOCOL: &str = "upstream_protocol";
    pub const OPENROUTER_PROVIDER_ROUTING: &str = "openrouter_provider_routing";
}

// On-disk field-name catalog; see module docs above.
#[allow(dead_code)]
pub mod route_fields {
    pub const ID: &str = "id";
    pub const NAME: &str = "name";
    pub const STRATEGY: &str = "strategy";
    pub const ACCEPTED_PROTOCOLS: &str = "accepted_protocols";
    pub const ENABLED: &str = "enabled";
    pub const RETRY_UNTIL_SUCCESS: &str = "retry_until_success";
    pub const UPDATED_AT: &str = "updated_at";
}

// On-disk field-name catalog; see module docs above.
#[allow(dead_code)]
pub mod route_target_fields {
    pub const ROUTE_ID: &str = "route_id";
    pub const PROVIDER_ID: &str = "provider_id";
    pub const COMBO_ID: &str = "combo_id";
    pub const MODEL: &str = "model";
    pub const PROTOCOL: &str = "protocol";
    pub const PRIORITY: &str = "priority";
    pub const WEIGHT: &str = "weight";
    pub const ENABLED: &str = "enabled";
}

// On-disk field-name catalog; see module docs above.
#[allow(dead_code)]
pub mod api_key_fields {
    pub const ID: &str = "id";
    pub const NAME: &str = "name";
    pub const TOKEN_HASH: &str = "token_hash";
    pub const ENABLED: &str = "enabled";
    pub const CREATED_AT: &str = "created_at";
    pub const LAST_USED_AT: &str = "last_used_at";
    pub const REQUEST_COUNT: &str = "request_count";
    pub const EXPIRES_AT: &str = "expires_at";
    pub const MAX_COST_MICRO_USD: &str = "max_cost_micro_usd";
    pub const SPENT_COST_MICRO_USD: &str = "spent_cost_micro_usd";
    /// Lifetime committed spend. Unlike `spent_cost_micro_usd` display
    /// values this counter never resets with the statistics window, so the
    /// gateway budget gate reads it as the hard enforcement total. Absent
    /// on keys created before the counter existed; absence reads as missing
    /// (not zero) until the startup backfill stamps it.
    pub const SPENT_COST_LIFETIME_MICRO_USD: &str = "spent_cost_lifetime_micro_usd";
    /// Whether the lifetime counter was reconciled against retained request
    /// history at startup. Absent/false means "not yet reconciled": a key
    /// with a cap and no reconciled counter must fail closed.
    pub const SPENT_COST_RECONCILED: &str = "spent_cost_reconciled";
    /// Set when a cost-bearing telemetry commit could not be confirmed for
    /// this key while its budget guard was held. The gate fails closed until
    /// the key is reconciled again at startup; a queued-but-uncommitted cost
    /// can therefore never open room for the next parallel request.
    pub const SPENT_COST_COMMIT_FAILED: &str = "spent_cost_commit_failed";
}

// On-disk field-name catalog; see module docs above.
#[allow(dead_code)]
pub mod proxy_fields {
    pub const ID: &str = "id";
    pub const NAME: &str = "name";
    pub const STRATEGY: &str = "strategy";
    pub const ENABLED: &str = "enabled";
    pub const CREATED_AT: &str = "created_at";
    pub const UPDATED_AT: &str = "updated_at";
}

// On-disk field-name catalog; see module docs above.
#[allow(dead_code)]
pub mod proxy_endpoint_fields {
    pub const PROXY_ID: &str = "proxy_id";
    pub const ENDPOINT_ID: &str = "endpoint_id";
    pub const URL: &str = "url";
    pub const SECRET: &str = "secret";
    pub const LABEL: &str = "label";
    pub const PRIORITY: &str = "priority";
    pub const ENABLED: &str = "enabled";
    pub const REF_PROXY_ID: &str = "ref_proxy_id";
}

pub const DEFAULT_KEY_STRATEGY: &str = "priority";
pub const KEY_STRATEGY_ROUND_ROBIN: &str = "round_robin";

impl Record {
    pub fn route_retry_until_success(&self) -> Result<bool, StorageError> {
        match self.field(route_fields::RETRY_UNTIL_SUCCESS) {
            Some(Field::Bool(value)) => Ok(*value),
            None | Some(Field::Null) => Ok(false),
            _ => Err(StorageError::Invalid(
                "route retry mode is malformed".to_owned(),
            )),
        }
    }
    pub fn provider_is_deleting(&self) -> Result<bool, StorageError> {
        match self.field(provider_fields::DELETING) {
            None | Some(Field::Null) => Ok(false),
            Some(Field::Bool(value)) => Ok(*value),
            _ => Err(StorageError::Invalid(
                "provider deletion state is malformed".to_owned(),
            )),
        }
    }
    pub fn provider_key_strategy(&self) -> Result<String, StorageError> {
        let strategy = self
            .optional_text(provider_fields::KEY_STRATEGY)?
            .unwrap_or(DEFAULT_KEY_STRATEGY)
            .to_owned();
        if strategy != DEFAULT_KEY_STRATEGY && strategy != KEY_STRATEGY_ROUND_ROBIN {
            return Err(StorageError::Invalid(
                "stored provider key strategy is invalid".to_owned(),
            ));
        }
        Ok(strategy)
    }
}

// On-disk field-name catalog; see module docs above.
#[allow(dead_code)]
pub mod stream_run_fields {
    pub const ID: &str = "id";
    pub const API_KEY_ID: &str = "api_key_id";
    pub const STATUS: &str = "status";
    pub const CREATED_AT: &str = "created_at";
    pub const LATEST_SEQUENCE: &str = "latest_sequence";
    pub const RETAINED_THROUGH: &str = "retained_through";
    pub const RETAINED_BYTES: &str = "retained_bytes";
    pub const REPLAY_COMPLETE: &str = "replay_complete";
    pub const ERROR: &str = "error";
    pub const FINISHED_AT: &str = "finished_at";
}

// On-disk field-name catalog; see module docs above.
#[allow(dead_code)]
pub mod stream_event_fields {
    pub const SEQUENCE: &str = "sequence";
    pub const PAYLOAD: &str = "payload";
}

// On-disk field-name catalog; see module docs above.
#[allow(dead_code)]
pub mod request_log_fields {
    pub const API_KEY_ID: &str = "api_key_id";
}
