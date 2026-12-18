import type { Protocol, UpstreamProtocol } from './protocols';

export interface ComboTarget {
  provider_id: string;
  model: string;
  /**
   * Set when this target nests another combo instead of naming a provider. The
   * server reports an empty `provider_id`/`model` for such a target and expands
   * the referenced combo in place when a request is routed, so `provider_id`
   * and `model` are meaningless whenever this is set.
   */
  combo_id?: string | null;
  protocol?: UpstreamProtocol | null;
  priority: number;
  enabled: boolean;
  weight?: number | null;
}

/** @deprecated Use ComboTarget for new dashboard code. */
export type RouteTarget = ComboTarget;

export interface GatewayCombo {
  id: string;
  name: string;
  strategy: string;
  accepted_protocols: Protocol[];
  /** Last-write timestamp; echo it back on full updates for optimistic concurrency. */
  updated_at?: string;
  /** Optimistic-concurrency guard sent on updates; ignored on create. */
  expected_updated_at?: string;
  /** Present on API responses; optional so older fixtures stay valid. */
  enabled?: boolean;
  /** Restarts an exhausted combo until it succeeds, except for HTTP 400/413. */
  retry_until_success?: boolean;
  targets: ComboTarget[];
}

/** @deprecated Use GatewayCombo for new dashboard code. */
export type GatewayRoute = GatewayCombo;

export interface GatewayModel {
  id?: string;
  model: string;
  provider_id: string;
  provider_name?: string;
  enabled?: boolean;
}

export interface ModelTestTarget {
  provider_id: string;
  model: string;
}

export interface ModelTestResult extends ModelTestTarget {
  test_passed: boolean;
  status?: number | null;
  latency_ms: number;
  message?: string | null;
  provider_response_body?: string | null;
}

export interface ModelTestResponse {
  results: ModelTestResult[];
}

export interface ProviderModelCatalog {
  models: string[];
  manual_models: string[];
  has_more?: boolean;
  next_cursor?: string | null;
}

export interface OpenRouterProviderRouting {
  only?: string[] | null;
  order?: string[] | null;
  ignore?: string[] | null;
  allow_fallbacks?: boolean | null;
  require_parameters?: boolean | null;
  zdr?: boolean | null;
  data_collection?: 'allow' | 'deny' | null;
  quantizations?: string[] | null;
}

export interface ProviderModelRoutingEntry {
  model: string;
  effective_upstream_protocol: UpstreamProtocol | null;
  override_protocol: UpstreamProtocol | null;
  routing_configured: boolean;
  provider_routing?: OpenRouterProviderRouting | null;
}

export interface ProviderModelRoutingPage {
  models: ProviderModelRoutingEntry[];
  next_cursor?: string | null;
  supported_protocols?: UpstreamProtocol[];
}

export interface ComboProviderOption {
  id: string;
  name: string;
  enabled: boolean;
  adapter_id?: string;
  supported_upstream_protocols?: UpstreamProtocol[];
}

export interface ComboProviderOptionPage {
  providers: ComboProviderOption[];
  next_cursor?: string | null;
}

export interface ProviderModelImportResult {
  models: string[];
  available: boolean;
  truncated: boolean;
  pruned?: string[];
  manual_kept?: number;
}
