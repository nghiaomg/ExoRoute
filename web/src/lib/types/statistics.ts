export interface StatisticsDimension {
  id: string;
  label: string;
  requests: number;
  
  percentage: number;
}

interface ModelBreakdown {
  average_latency_ms: number;
  model: string;
  
  provider: string | null;
  input_tokens: number;
  output_tokens: number;
  
  cache_hit_rate: number;
  requests: number;
  successes: number;
  
  success_rate: number;
}

interface CostFields {
  
  cost_micro_usd: number | null;
  
  cost_reported_micro_usd: number;
  cost_events: number;
  missing_cost_events: number;
}

export interface ProviderBreakdown extends CostFields {
  
  provider: string | null;
  requests: number;
  successes: number;
  
  success_rate: number;
  average_latency_ms: number;
  input_tokens: number;
  output_tokens: number;
}

interface StatusBreakdown {
  status: number;
  requests: number;
  successes: number;
  average_latency_ms: number;
}

export interface SeriesPoint extends CostFields {
  
  start: string;
  requests: number;
  successes: number;
  failures: number;
  input_tokens: number;
  output_tokens: number;
  average_latency_ms: number;
}

interface LatencySummary {
  average_ms: number;
  p50_ms: number | null;
  
  p50_is_floor: boolean;
  p95_ms: number | null;
  p95_is_floor: boolean;
  p99_ms: number | null;
  p99_is_floor: boolean;
  open_ended: boolean;
  bucket_bounds_ms: number[];
  buckets: number[];
  samples: number;
}

interface CostSummary extends CostFields {
  requests: number;
}

interface SeriesView {
  points: SeriesPoint[];
  bucket_seconds: number;
  truncated: boolean;
}

interface RowsView<T> {
  rows: T[];
  truncated: boolean;
}

export interface RequestStatistics {
  range: '1d' | '7d' | '30d';
  total_requests: number;
  successes: number;
  failures: number;
  
  success_rate: number;
  average_latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  
  cache_ratio: number;
  as_of: string;
  collection_started_at: string | null;
  complete: boolean;
  dropped_events: number;
  aggregation_current: boolean;
  api_keys: { top: StatisticsDimension[]; others: number };
  models: { top: StatisticsDimension[]; others: number };
  model_breakdown: ModelBreakdown[];
  model_breakdown_truncated: boolean;
  
  route_breakdown: RouteBreakdown[];
  
  route_breakdown_truncated: boolean;
  
  route_breakdown_incomplete: boolean;
  
  logged_requests: number;
  
  model_breakdown_incomplete: boolean;
  providers: RowsView<ProviderBreakdown>;
  statuses: RowsView<StatusBreakdown>;
  series: SeriesView;
  latency: LatencySummary;
  cost: CostSummary;
  
  history_truncated: boolean;
  
  average_time_to_first_token_ms: number | null;
  time_to_first_token_samples: number;
  
  status_history_incomplete?: boolean;
}

export interface GatewayApiKeyStatistics extends Omit<RequestStatistics, 'api_keys'> {
  api_key_id: string;
  api_key_name: string;
}

interface GatewayApiKeySummary {
  api_key_id: string;
  total_requests: number;
  successes: number;
  failures: number;
  
  success_rate: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
}

export interface GatewayApiKeySummaries {
  range: RequestStatistics['range'];
  keys: GatewayApiKeySummary[];
}

interface RouteBreakdown {
  route_id?: string;
  route_alias: string;
  requests: number;
  successes: number;
  failures: number;
  average_latency_ms?: number;
  success_rate: number;
}

export interface GatewayApiKey {
  id: string;
  name: string;
  enabled: boolean;
  created_at: string;
  last_used_at?: string | null;
  request_count?: number;
  max_cost_micro_usd?: number | null;
  rpm?: number | null;
  priority?: boolean;
  capture_until?: number | null;
  spent_cost_micro_usd?: number;
  expires_at?: string | null;
  failed_requests?: number;
  success_requests?: number;
  
  success_rate?: number;
  input_tokens?: number;
  output_tokens?: number;
  cached_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  avg_latency_ms?: number;
  
  allowed_provider_ids?: string[] | null;
  
  allowed_models?: string[] | null;
  
  scope_restricted?: boolean;
  
  scope_provider_restricted?: boolean;
  
  scope_model_restricted?: boolean;
  
  scope_valid?: boolean;
}

export interface GatewayApiKeyScopeInput {
  allowed_provider_ids: string[];
  allowed_models: string[];
}

export interface GatewayApiKeyPage {
  api_keys: GatewayApiKey[];
  next_cursor?: string | null;
  
  range?: string;
}

export interface Overview {
  provider_count: number;
  api_key_count?: number;
  enabled_api_key_count?: number;
  combo_count: number;
  route_count: number;
  request_count: number;
  dropped_request_logs: number;
  uptime_seconds: number;
  /** False once the database failed an integrity check; writes are then stopped. */
  storage_healthy?: boolean;
}

export interface UpstreamLiveSnapshot {
  enabled_provider_count: number;
}

export interface TrafficPoint {
  requests: number;
  tokens: number;
}

export interface TrafficSegment {
  model: string | null;
  provider: string | null;
  points: TrafficPoint[];
}

interface TrafficCoverage {
  source: 'rollups' | 'request_logs';
  covered_from: number | null;
  complete: boolean;
}

export interface TrafficSeries {
  starts: number[];
  requests: TrafficSegment[];
  tokens: TrafficSegment[];
  truncated: boolean;
  coverage: TrafficCoverage;
}

export type TrafficRange = { range: '1H' | '24H' | '7D' | '30D' | '90D' } | { start: number; end: number };

export interface CapturedContent {
  protocol: 'chat_completions' | 'responses' | 'messages';
  request: string;
  response: string;
  request_truncated: boolean;
  response_truncated: boolean;
  created_at: number;
  expires_at: number;
}
