//! Pure selectors for the Overview control center. All figures derive from
//! existing dashboard API payloads; no synthetic or hardcoded traffic data.

import type { OverviewComboName, OverviewProviderRow, RequestLog, RequestStatistics } from '../../lib/types';

/** Time ranges offered by the overview filter, in display order. */
export type RangeKey = '24H' | '7D' | '30D';

/**
 * Only 1d/7d/30d have real rollup data: `range_window` in
 * `src/admin/statistics.rs` accepts those three values and telemetry retains
 * minute history for 31 days. Shorter or custom windows are simply not
 * offered — a disabled option advertises a feature that does not exist.
 */
export const RANGES: ReadonlyArray<{
  key: RangeKey;
  apiRange: '1d' | '7d' | '30d';
}> = [
  { key: '24H', apiRange: '1d' },
  { key: '7D', apiRange: '7d' },
  { key: '30D', apiRange: '30d' },
];

export type ProviderHealth = {
  total: number;
  active: number;
  degraded: number;
  disabled: number;
  invalidKeys: number;
};

/**
 * Provider health blends configuration with the traffic the provider
 * actually served in the selected window (`stats.providers.rows`): a
 * configured provider that fails every request is degraded, not active,
 * whatever its key flags say. Providers with a row but no config entry are
 * still counted — history outlives a config deletion. The worst row wins:
 * a provider below 95% success over at least 10 requests is degraded.
 */
export function providerHealthFromStats(
  providers: OverviewProviderRow[],
  stats: RequestStatistics,
): ProviderHealth {
  const health: ProviderHealth = { total: 0, active: 0, degraded: 0, disabled: 0, invalidKeys: 0 };
  const rows = new Map<string, { success_rate: number; requests: number }>();
  for (const row of stats.providers.rows) {
    if (row.provider) rows.set(row.provider, row);
  }
  const seen = new Set<string>();
  for (const provider of providers) {
    seen.add(provider.id);
    health.total += 1;
    if (!provider.enabled) {
      health.disabled += 1;
      continue;
    }
    const invalid = provider.invalid_api_key_count ?? 0;
    health.invalidKeys += invalid;
    const row = rows.get(provider.id);
    const failing = row != null && row.requests >= 10 && row.success_rate < 95;
    if (invalid > 0 || failing) health.degraded += 1;
    else health.active += 1;
  }
  for (const [providerId, row] of rows) {
    if (seen.has(providerId)) continue;
    health.total += 1;
    if (row.requests >= 10 && row.success_rate < 95) health.degraded += 1;
    else health.active += 1;
  }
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

/** Ranked combo traffic: alias groups from statistics, matched to configured combos. */
export function comboTraffic(stats: RequestStatistics, combos: OverviewComboName[]): TrafficRow[] {
  const total = stats.route_breakdown.reduce((sum, row) => sum + row.requests, 0);
  const byId = new Map(combos.map((combo) => [combo.id, combo.name]));
  return [...stats.route_breakdown]
    .sort((a, b) => b.requests - a.requests)
    .slice(0, 5)
    .map((row, index) => ({
      // Rank index keeps the key unique when the backend reports repeated
      // aliases (same model served by different providers).
      id: `${row.route_alias}:${index}`,
      label: byId.get(row.route_alias) ?? row.route_alias,
      requests: row.requests,
      share: shareOf(row.requests, total),
      successRate: Math.round(row.success_rate),
      cacheHitRate: null,
    }));
}

/** Ranked model traffic uses the backend model breakdown when available. */
export function modelTraffic(stats: RequestStatistics): TrafficRow[] {
  const total = stats.model_breakdown.reduce((sum, row) => sum + row.requests, 0);
  return [...stats.model_breakdown]
    .sort((a, b) => b.requests - a.requests)
    .slice(0, 5)
    .map((row, index) => ({
      // The backend splits one model into a row per serving provider, so the
      // model name alone is not a unique Svelte key; qualify it with provider
      // and rank to avoid each_key_duplicate crashes on the overview page.
      id: `${row.model}:${row.provider ?? ''}:${index}`,
      label: row.model,
      requests: row.requests,
      share: shareOf(row.requests, total),
      successRate: Math.round(row.success_rate),
      cacheHitRate: Math.round(row.cache_hit_rate),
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

/**
 * One trend bucket with every field a chart mode needs. The tokens total
 * stays input+output for callers that only want the combined figure, while
 * inputTokens/outputTokens and successes/failures feed the stacked
 * segments. The split comes from the same backend series point, never from
 * a second estimate.
 */
export type TrendPoint = {
  label: string;
  requests: number;
  tokens: number;
  latencyMs: number;
  successes: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  /**
   * Per-model slice of this bucket, parallel to the series layer order
   * (busiest model first, folded remainder last). Absent on snapshots taken
   * before the backend shipped model layers; callers fall back to the
   * aggregate segments.
   */
  byModel?: {
    requests: number[];
    tokens: number[];
    /** Weighted latency numerator (summed duration ms) per layer. */
    latencyNumerator: number[];
    labels: string[];
  };
};

/**
 * One trend column per backend series bucket: 24 hourly buckets for `24H`,
 * 7 daily buckets for `7D` and 30 daily buckets for `30D`. The backend
 * (`series_spec` in `src/infra/telemetry/history.rs`) already buckets at
 * that width, so re-bucketing here would silently merge columns the range
 * picker promised — never fold points together.
 */
export function trendPoints(stats: RequestStatistics, metric: 'requests' | 'tokens' | 'latency'): TrendPoint[] {
  const points = stats.series.points;
  if (!points.length) return [];
  const layerLabels = stats.series.model_labels ?? [];
  const at = (layers: number[][] | undefined, layerIdx: number, bucketIdx: number): number =>
    layers?.[layerIdx]?.[bucketIdx] ?? 0;
  const layerCount = Math.max(
    stats.series.models?.length ?? 0,
    stats.series.model_tokens?.length ?? 0,
    stats.series.model_latency_ms_num?.length ?? 0,
  );
  return points.map((point, i) => {
    const byModel = layerCount > 0
      ? {
          requests: Array.from({ length: layerCount }, (_v, layerIdx) => at(stats.series.models, layerIdx, i)),
          tokens: Array.from({ length: layerCount }, (_v, layerIdx) => at(stats.series.model_tokens, layerIdx, i)),
          latencyNumerator: Array.from({ length: layerCount }, (_v, layerIdx) => at(stats.series.model_latency_ms_num, layerIdx, i)),
          labels: layerLabels,
        }
      : undefined;
    return {
      label: point.start.slice(5, 16),
      requests: point.requests,
      tokens: point.input_tokens + point.output_tokens,
      latencyMs: point.average_latency_ms,
      successes: point.successes,
      failures: point.failures,
      inputTokens: point.input_tokens,
      outputTokens: point.output_tokens,
      byModel,
    };
  });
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
