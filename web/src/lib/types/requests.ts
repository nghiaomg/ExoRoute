export interface RequestAttempt {
  provider_id?: string | null;
  provider_credential_id?: string | null;
  model: string;
  upstream_protocol: string;
  status: number;
  at_ms: number;
  error?: string | null;
}

export interface RequestLog {
  id?: string;
  request_id?: string;
  route_alias?: string;
  provider_id?: string;
  provider_credential_id?: string | null;
  api_key_id?: string | null;
  api_key_name?: string | null;
  model: string;
  client_protocol?: string;
  upstream_protocol?: string;
  status?: number;
  duration_ms?: number;
  input_tokens?: number;
  output_tokens?: number;
  cached_tokens?: number;
  cache_input_tokens?: number;
  reasoning_effort?: string | null;

  proxy_id?: string | null;
  proxy_name?: string | null;
  cost_micro_usd?: number | null;
  error?: string | null;
  first_output_ms?: number | null;
  attempts?: number | null;
  attempt_log?: RequestAttempt[];
  created_at: string;
}

export interface RequestLiveRow extends RequestLog {
  live: true;
  live_id: string;
  started_at_ms: number;
}

export function isLiveRequest(request: RequestLog | RequestLiveRow): request is RequestLiveRow {
  return 'live' in request && request.live === true;
}

export type RequestLiveConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'unavailable';

export type RequestLiveEvent =
  | {
      type: 'snapshot';
      requests: RequestLiveRow[];
      truncated: boolean;
      limit: number;
      active_count: number;
    }
  | {
      type: 'started';
      request: RequestLiveRow;
      active_count?: number;
    }
  | {
      type: 'updated';
      live_id: string;
      provider_id: string | null;
      latest_log_id: string | null;
      input_tokens?: number | null;
      output_tokens?: number | null;
      cached_tokens?: number | null;
      cache_input_tokens?: number | null;
      reasoning_effort?: string | null;
    }
  | {
      type: 'finished';
      live_id: string;
      request: RequestLog | null;
      finished_at_ms: number;
      active_count?: number;
    }
  | {
      type: 'capacity';
      truncated: boolean;
      limit: number;
      active_count?: number;
    };

export interface RequestLogPage {
  requests: RequestLog[];
  next_cursor?: string | null;
  page_size: number;
  page?: number;
  total?: number;
  page_count?: number;
  partial?: boolean;
}

export interface RequestLogFilters {
  cursor?: string | null;
  page?: number;
  client_protocol?: string;
  api_key_id?: string;
  model?: string;
  provider_id?: string;
  route_id?: string;
  route_alias?: string;
  status?: 'success' | 'failure' | '2xx' | '4xx' | '5xx' | string;
  created_after?: string;
  created_before?: string;
  q?: string;
  min_duration_ms?: number;
  min_cost_micro_usd?: number;
  failover?: boolean;
  limit?: number;
}

export interface LatencyPercentiles {
  p50: number;
  p95: number;
  p99: number;
  samples: number;
}

export interface CostGroup {
  id: string;
  name: string | null;
  requests: number;
  cost_micro_usd: number;
}

export interface RequestAnalysis {
  requests: number;
  failures: number;
  /** True when only the newest requests of the range were read. */
  partial: boolean;
  duration_ms: LatencyPercentiles | null;
  first_output_ms: LatencyPercentiles | null;
  models: CostGroup[];
  providers: CostGroup[];
  api_keys: CostGroup[];
  errors: Array<{ status: number; message: string; count: number }>;
}
