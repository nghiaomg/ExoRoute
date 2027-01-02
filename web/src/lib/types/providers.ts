import type { UpstreamProtocol } from './protocols';

type ProviderCategory = 'custom' | 'cloud_api' | 'gateway' | 'oauth';
type ProviderLabel = 'free' | 'free_tier';
export type ProviderThinkingMode = 'preserve' | 'override' | 'remove';
export type ProviderKeyStrategy = 'priority' | 'round_robin';

export interface ProviderAdapterCapabilities {
  api_keys: boolean;
  oauth_accounts: boolean;
  local_usage_meter?: boolean;
  local_quota_tracking?: boolean;
  model_discovery: boolean;
  usage_limits: boolean;
  api_key_usage: boolean;
  api_key_usage_status?: 'supported' | 'unverified' | 'unsupported';
  api_key_auth_assist: boolean;
  model_catalog_authoritative: boolean;
  event_stream_response: boolean;
  auth_panel: string | null;
  model_protocol_routing?: boolean;
  supported_upstream_protocols?: UpstreamProtocol[];
}

export interface ProviderPreset {
  id: string;
  adapter_id: string;
  name: string;
  description: string;
  category: ProviderCategory;
  labels: ProviderLabel[];
  default_base_url?: string | null;
  default_logo_url?: string | null;
  default_model_prefix?: string | null;
  default_auth_type: string;
  supported_auth_types: string[];
  default_preferred_protocol: UpstreamProtocol | string;
  default_supported_protocols: Array<UpstreamProtocol | string>;
  protocol_selectable: boolean;
  capabilities: ProviderAdapterCapabilities;
}

export interface Provider {
  id: string;
  adapter_id: string;
  capabilities?: ProviderAdapterCapabilities | null;
  name: string;
  base_url: string;
  logo_url?: string | null;
  model_prefix?: string;
  enabled: boolean;
  auth_type: string;
  auth_header?: string | null;
  custom_headers?: string[];
  api_key?: string | null;
  api_key_count?: number;
  invalid_api_key_count?: number;
  model_count?: number;
  local_rpm_target?: number;
  proxy_id?: string | null;
  thinking_mode?: ProviderThinkingMode;
  thinking_override?: string | null;
  key_strategy?: ProviderKeyStrategy;
  preferred_protocol: UpstreamProtocol | string;
  supported_protocols: UpstreamProtocol[];
}

export interface ProviderCustomHeaderInput {
  name: string;
  value?: string | null;
}

export interface ProviderKey {
  id: string;
  name: string;
  credential_type?: 'api_key' | 'oauth';
  enabled: boolean;
  invalid: boolean;
  usage_budget_5h_micros?: number | null;
  usage_budget_7d_micros?: number | null;
  usage_budget_30d_micros?: number | null;
  last_error?: string | null;
  last_test_passed?: boolean | null;
  last_test_state?: 'completed' | 'deferred' | string | null;
  last_test_status?: number | null;
  created_at: string;
  last_used_at?: string | null;
}

export interface ProviderUsageQuota {
  id: string;
  label: string;
  
  used_percent: number;
  
  remaining_percent: number;
  used_amount?: number | null;
  limit_amount?: number | null;
  unit?: string | null;
  
  reset_at?: number | null;
  window_seconds?: number | null;
  uncapped?: boolean;
  reset_period?: 'daily' | 'weekly' | 'monthly' | null;
}

interface ProviderUsageSnapshot {
  plan?: string | null;
  limit_reached: boolean;
  reset_credits_available?: number | null;
  quotas: ProviderUsageQuota[];
  credit_balance?: {
    unit: string;
    monthly_remaining?: number | null;
    purchased_remaining?: number | null;
    free_remaining?: number | null;
    period_used?: number | null;
    period_ends_at?: number | null;
  } | null;
}

export interface ProviderUsageAccount {
  key_id: string;
  name: string;
  status: 'fresh' | 'stale' | 'partial' | 'unknown' | 'unavailable' | 'reauth_required' | 'disabled';
  snapshot?: ProviderUsageSnapshot | null;
  provider_quota?: {
    status: 'available' | 'unsupported' | 'unknown';
    source?: string;
    message?: string;
    snapshot?: ProviderUsageSnapshot | null;
  } | null;
  local_meter?: {
    source: 'exoroute_local_meter';
    status: 'fresh' | 'stale' | 'partial' | 'unknown';
    updated_at_ms?: number;
    dropped_events?: number;
    budget_usd?: { '5h'?: number | null; '7d'?: number | null; '30d'?: number | null };
    windows: Record<string, {
      cost_micro_usd?: number | null;
      requests: number;
      input_tokens: number;
      output_tokens: number;
      cost_events: number;
      missing_cost_events: number;
    }>;
  } | null;
  
  fetched_at_ms?: number | null;
  message?: string | null;
}

export interface ProviderUsageResult {
  accounts: ProviderUsageAccount[];
  next_cursor?: string | null;
}

export interface ProviderKeyUsageResult {
  account: ProviderUsageAccount;
}

export interface ProviderKeyPage {
  keys: ProviderKey[];
  next_cursor?: string | null;
  total?: number | null;
}

interface ProviderKeyTest {
  index: number;
  test_passed: boolean;
  test_state?: 'completed' | 'deferred' | string | null;
  status?: number | null;
  message?: string | null;
  warning?: string | null;
}

export interface ProviderCreateResult {
  ok: boolean;
  id: string;
  key_tests: ProviderKeyTest[];
}

export interface ProviderKeyProbeInput {
  adapter_id: string;
  base_url: string;
  auth_type: string;
  auth_header?: string | null;
  preferred_protocol: string;
  api_key: string;
}

export interface ProviderKeyProbeResult {
  test_passed: boolean;
  test_state: string;
  status: number | null;
  message: string | null;
  warning: string | null;
}

export interface ProviderUpdateResult {
  ok: boolean;
  key_tests: ProviderKeyTest[];
}

export interface ProviderThinkingSettingsInput {
  mode: ProviderThinkingMode;
  override_text?: string | null;
}

export interface ProviderThinkingSettingsResult {
  ok: boolean;
}

export interface ProviderKeyStrategyInput {
  strategy: ProviderKeyStrategy;
}

export interface ProviderKeyStrategyResult {
  ok: boolean;
  strategy: ProviderKeyStrategy;
}

export interface ProviderAuthStartResult {
  flow_id: string;
  authorization_url: string;
  
  method?: 'authorization_code' | 'device_code';
  
  user_code?: string;
  expires_in?: number;
  
  interval?: number;
}

export interface ProviderAuthStatus {
  status: 'pending' | 'awaiting_confirmation' | 'connected' | 'failed' | 'expired';
  message?: string;
  user_code?: string | null;
  verification_url?: string | null;
  /** Name of the account waiting for confirmation, shown before it is stored. */
  account_name?: string | null;
}

export interface ProviderAuthConfirmResult {
  status: 'connected' | 'failed';
}

export interface ProviderAuthPollResult {
  status: ProviderAuthStatus['status'];
  message?: string | null;
}

export interface ProviderAuthCompletionResult {
  flow_id: string;
  provider_id: string;
  status: ProviderAuthStatus['status'];
}

export interface ProviderApiKeyAuthStartResult {
  flow_id: string;
  auth_url: string;
  callback_url: string;
  expires_at_ms: number;
}

export interface ProviderApiKeyAuthStatus {
  status: 'pending' | 'received' | 'applying' | 'applied' | 'failed' | 'expired';
  message?: string | null;
  user_id?: string | null;
  user_name?: string | null;
  key_name?: string | null;
  provider_key_id?: string | null;
  expires_at_ms?: number | null;
}

export interface ProviderKeyCreateResult {
  ok: boolean;
  id: string;
  test_passed: boolean;
  status?: number | null;
  warning?: string | null;
}

export interface ProviderQuotaResult {
  provider_id: string;
  window_seconds: number;
  requests_last_60_seconds: number;
  target_rpm: number;
  
  remaining_percent: number;
  
  used_percent: number;
  coverage_seconds: number;
  sampled_at_ms: number;
  status: 'ready' | 'warming_up' | 'capacity_limited';
  source: 'exoroute_local' | string;
  nvidia_source: 'not_documented' | string;
}

export interface ProviderQuotaOverviewRow {
  provider_id: string;
  name: string;
  adapter_id: string;
  status: 'known' | 'unknown' | 'unsupported';
  known_keys: number;
  limit_reached_keys: number;
  best_headroom_percent: number | null;
  next_reset_at: number | null;
  fetched_at_ms: number | null;
}

export interface ProviderQuotaOverviewPage {
  providers: ProviderQuotaOverviewRow[];
  next_cursor: string | null;
}


export interface QuotaHistoryPoint {
  /** Unix minute of the reading's bucket. */
  minute: number;
  quotas: Array<{ id: string; label: string; remaining_percent: number; reset_at?: number | null }>;
}

export interface ProviderKeyQuotaHistory {
  key_id: string;
  points: QuotaHistoryPoint[];
}
