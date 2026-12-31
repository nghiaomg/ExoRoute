import type { KeyPortalModelRow, KeyPortalRequestRow } from '../../lib/api/keyPortal';

export interface StatusClassCounts {
  success: number;
  clientError: number;
  serverError: number;
}

/// Groups HTTP status codes into 2xx, 4xx and 5xx. Other codes count as client errors
/// so that every request is shown in exactly one segment.
export function statusClassCounts(rows: Pick<KeyPortalRequestRow, 'status_code'>[]): StatusClassCounts {
  const counts: StatusClassCounts = { success: 0, clientError: 0, serverError: 0 };
  for (const row of rows) {
    if (row.status_code >= 200 && row.status_code < 300) counts.success += 1;
    else if (row.status_code >= 500) counts.serverError += 1;
    else counts.clientError += 1;
  }
  return counts;
}

/// Nearest-rank percentile over the given values. Returns 0 for an empty list.
export function percentile(values: number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil(fraction * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

export interface LatencySummary {
  count: number;
  p50: number;
  p95: number;
  max: number;
}

export function latencySummary(rows: Pick<KeyPortalRequestRow, 'latency_ms'>[]): LatencySummary {
  const values = rows.map((row) => row.latency_ms);
  return {
    count: values.length,
    p50: percentile(values, 0.5),
    p95: percentile(values, 0.95),
    max: values.length ? Math.max(...values) : 0,
  };
}

/// Share of input tokens served from cache, as a percentage (0-100). Cached tokens are
/// reported separately from input tokens, so the denominator is input plus cached.
/// Returns null when no input was recorded.
export function cacheHitRate(cachedTokens: number, inputTokens: number): number | null {
  const total = inputTokens + cachedTokens;
  if (total <= 0) return null;
  return (cachedTokens / total) * 100;
}

/// Micro-USD per 1,000 tokens, or null when no tokens or cost were recorded.
export function costPerThousandTokens(costMicroUsd: number, tokens: number): number | null {
  if (tokens <= 0 || costMicroUsd <= 0) return null;
  return costMicroUsd / tokens * 1000;
}

export interface ModelShare {
  model: string;
  requests: number;
  failed: number;
  succeeded: number;
}

/// Per-model request split into succeeded and failed for stacked bars.
export function modelRequestShares(models: KeyPortalModelRow[]): ModelShare[] {
  return models.map((row) => ({
    model: row.model,
    requests: row.requests,
    failed: row.failed,
    succeeded: Math.max(0, row.requests - row.failed),
  }));
}

/// Percent width for one segment of a stacked bar. Zero total yields 0 so empty bars stay empty.
export function segmentPercent(value: number, total: number): number {
  if (total <= 0 || value <= 0) return 0;
  return Math.min(100, (value / total) * 100);
}
