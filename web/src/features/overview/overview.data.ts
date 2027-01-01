

import { errorRate, ERROR_RATE_FAIL, ERROR_RATE_WARN } from '../../lib/failure-rate';
import type { GatewayCombo, Provider, ProviderBreakdown, ProviderQuotaResult, RequestLog, RequestStatistics } from '../../lib/types';

export type RangeKey = '1H' | '24H' | '7D' | '30D' | '90D' | 'CUSTOM';

export const RANGES: ReadonlyArray<{
  key: RangeKey;
  apiRange: '1d' | '7d' | '30d' | null;
}> = [
  { key: '1H', apiRange: null },
  { key: '24H', apiRange: '1d' },
  { key: '7D', apiRange: '7d' },
  { key: '30D', apiRange: '30d' },
  { key: '90D', apiRange: null },
  { key: 'CUSTOM', apiRange: null },
];
export const LATENCY_TARGET_MS = 15000;

export type ProviderHealth = {
  total: number;
  active: number;
  degraded: number;
  disabled: number;
  invalidKeys: number;
  /** Degraded only because of failing traffic: still serving requests. */
  erroring?: number;
};

export function providerHealth(
  providers: Provider[],
  quotas: Map<string, ProviderQuotaResult>,
  traffic: ReadonlyArray<ProviderBreakdown> = [],
): ProviderHealth {
  const failing = new Set(traffic
    .filter((row) => errorRate(row.requests - row.successes, row.requests) >= ERROR_RATE_WARN)
    .map((row) => row.provider));
  const health: ProviderHealth = { total: providers.length, active: 0, degraded: 0, disabled: 0, invalidKeys: 0 };
  providers.forEach((provider) => {
    if (!provider.enabled) {
      health.disabled += 1;
      return;
    }
    const invalid = provider.invalid_api_key_count ?? 0;
    const quota = quotas.get(provider.id);
    const limited = quota?.status === 'capacity_limited' || (quota?.remaining_percent ?? 100) <= 0;
    if (invalid > 0) health.invalidKeys += invalid;
    if (invalid > 0 || limited) health.degraded += 1;
    else if (failing.has(provider.id)) {
      health.degraded += 1;
      health.erroring = (health.erroring ?? 0) + 1;
    }
    else health.active += 1;
  });
  return health;
}

export type TrafficRow = {
  id: string;
  label: string;
  requests: number;
  share: number;
  successRate: number;
  cacheHitRate: number | null;
};

function shareOf(requests: number, total: number): number {
  return total > 0 ? Math.round((requests / total) * 1000) / 10 : 0;
}

export function comboTraffic(stats: RequestStatistics, combos: GatewayCombo[]): TrafficRow[] {
  const total = stats.route_breakdown.reduce((sum, row) => sum + row.requests, 0);
  const byId = new Map(combos.map((combo) => [combo.id, combo.name]));
  const names = new Set(combos.map((combo) => combo.name));
  return stats.route_breakdown
    .filter((row) => byId.has(row.route_alias) || names.has(row.route_alias))
    .sort((a, b) => b.requests - a.requests)
    .slice(0, 5)
    .map((row, index) => ({

      id: `${row.route_alias}:${index}`,
      label: byId.get(row.route_alias) ?? row.route_alias,
      requests: row.requests,
      share: shareOf(row.requests, total),
      successRate: Math.round(row.success_rate),
      cacheHitRate: null,
    }));
}

export function modelTraffic(stats: RequestStatistics): TrafficRow[] {
  const total = stats.model_breakdown.reduce((sum, row) => sum + row.requests, 0);
  return [...stats.model_breakdown]
    .sort((a, b) => b.requests - a.requests)
    .slice(0, 5)
    .map((row, index) => ({

      id: `${row.model}:${row.provider ?? ''}:${index}`,
      label: row.model,
      requests: row.requests,
      share: shareOf(row.requests, total),
      successRate: Math.round(row.success_rate),
      cacheHitRate: Math.round(row.cache_hit_rate),
    }));
}

export type TopModelRow = {
  key: string;
  model: string;
  provider: string;
  requests: number;
  share: number;
  successRate: number;
  tokens: number;
  latencyMs: number | null;
};

export function topModelRows(stats: RequestStatistics): TopModelRow[] {
  const total = stats.model_breakdown.reduce((sum, row) => sum + row.requests, 0);
  return [...stats.model_breakdown]
    .sort((a, b) => b.requests - a.requests)
    .slice(0, 6)
    .map((row, index) => ({
      key: `${row.model}:${row.provider ?? ''}:${index}`,
      model: row.model,
      provider: row.provider ?? '—',
      requests: row.requests,
      share: shareOf(row.requests, total),
      successRate: Math.round(row.success_rate),
      tokens: row.input_tokens + row.output_tokens,
      latencyMs: row.requests > 0 ? Math.round(row.average_latency_ms) : null,
    }));
}

export type StatusGroups = { ok: number; client: number; server: number; other: number };

export function statusGroups(stats: RequestStatistics | null): StatusGroups {
  const groups: StatusGroups = { ok: 0, client: 0, server: 0, other: 0 };
  if (!stats) return groups;
  for (const row of stats.statuses.rows) {
    const status = row.status || 0;
    if (status >= 200 && status < 300) groups.ok += row.requests;
    else if (status >= 400 && status < 500) groups.client += row.requests;
    else if (status >= 500 && status < 600) groups.server += row.requests;
    else groups.other += row.requests;
  }
  return groups;
}

export type TrendPoint = {
  label: string;
  requests: number;
  tokens: number;
  latencyMs: number;
  successes: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
};

export function trendPoints(stats: RequestStatistics): TrendPoint[] {
  const points = stats.series.points;
  if (!points.length) return [];
  const step = Math.max(1, Math.ceil(points.length / 12));
  const result: TrendPoint[] = [];
  for (let i = 0; i < points.length; i += step) {
    const slice = points.slice(i, i + step);
    const inputTokens = slice.reduce((sum, p) => sum + p.input_tokens, 0);
    const outputTokens = slice.reduce((sum, p) => sum + p.output_tokens, 0);
    result.push({
      label: slice[0]?.start.slice(5, 16) ?? '',
      requests: slice.reduce((sum, p) => sum + p.requests, 0),
      tokens: inputTokens + outputTokens,
      latencyMs: Math.round(slice.reduce((sum, p) => sum + p.average_latency_ms, 0) / slice.length),
      successes: slice.reduce((sum, p) => sum + p.successes, 0),
      failures: slice.reduce((sum, p) => sum + p.failures, 0),
      inputTokens,
      outputTokens,
    });
  }
  return result;
}

export type RequestFilter = 'all' | 'success' | 'errors';

export function filterRequests(rows: RequestLog[], filter: RequestFilter, model: string): RequestLog[] {
  const query = model.trim().toLowerCase();
  return rows.filter((row) => {
    const status = row.status ?? 0;
    if (filter === 'success' && !(status >= 200 && status < 300)) return false;
    if (filter === 'errors' && (status >= 200 && status < 300)) return false;
    if (query && !`${row.model} ${row.route_alias ?? ''} ${row.provider_id ?? ''}`.toLowerCase().includes(query)) return false;
    return true;
  });
}

export type OverviewTone = 'ok' | 'warn' | 'fail' | 'idle';

export interface OverviewStatus {
  tone: OverviewTone;
  message: string;
}

export { ERROR_RATE_FAIL, ERROR_RATE_WARN };

export function overviewStatus(input: { total: number; failures: number; health: ProviderHealth }): OverviewStatus {
  if (input.total === 0) return { tone: 'idle', message: 'No traffic in this range' };
  if (input.health.total > 0 && input.health.active === 0 && !input.health.erroring) return { tone: 'fail', message: 'No healthy providers' };
  const rate = input.failures / input.total;
  if (rate >= ERROR_RATE_FAIL) return { tone: 'fail', message: 'Most requests are failing' };
  if (rate >= ERROR_RATE_WARN) return { tone: 'warn', message: 'Errors elevated' };
  if (input.health.degraded > 0) return { tone: 'warn', message: 'Some providers degraded' };
  return { tone: 'ok', message: 'Healthy' };
}
