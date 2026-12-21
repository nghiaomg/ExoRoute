

import { isLiveRequest, type RequestLiveRow, type RequestLog, type RequestLogFilters } from '../../lib/types';
import { requestDurationMs, type Translate } from '../../lib/format';

export type RequestOutcome = 'active' | 'success' | 'failure';

export function requestOutcome(request: RequestLog | RequestLiveRow): RequestOutcome {
  if (isLiveRequest(request)) return 'active';
  return request.status != null && request.status >= 200 && request.status < 300 ? 'success' : 'failure';
}

export type RequestOutcomeCounts = {
  active: number;
  success: number;
  failure: number;
};

export type RequestPageMetrics = {
  counts: RequestOutcomeCounts;
  total: number;

  successRate: number | null;

  p95DurationMs: number | null;

  slowestDurationMs: number | null;
};

export function requestOutcomeCounts(rows: Array<RequestLog | RequestLiveRow>): RequestOutcomeCounts {
  const counts: RequestOutcomeCounts = { active: 0, success: 0, failure: 0 };
  for (const row of rows) counts[requestOutcome(row)] += 1;
  return counts;
}

export function requestPageMetrics(
  rows: Array<RequestLog | RequestLiveRow>,
  liveClockMs: number,
): RequestPageMetrics {
  const counts = requestOutcomeCounts(rows);
  const finished = counts.success + counts.failure;
  const durations = rows
    .filter((row) => !isLiveRequest(row))
    .map((row) => requestDurationMs(row, liveClockMs))
    .filter((value): value is number => value != null)
    .sort((left, right) => left - right);
  return {
    counts,
    total: rows.length,
    successRate: finished > 0 ? (counts.success / finished) * 100 : null,
    p95DurationMs: percentile(durations, 0.95),
    slowestDurationMs: durations.length ? (durations[durations.length - 1] ?? null) : null,
  };
}

function percentile(sorted: number[], fraction: number): number | null {
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return sorted[index] ?? null;
}

export const SLOW_DURATION_MS = 2000;
export const VERY_SLOW_DURATION_MS = 8000;

export type DurationTone = 'fast' | 'slow' | 'verySlow';

export function durationTone(ms: number | null): DurationTone {
  if (ms != null && ms >= VERY_SLOW_DURATION_MS) return 'verySlow';
  if (ms != null && ms >= SLOW_DURATION_MS) return 'slow';
  return 'fast';
}

export function durationBarPercent(ms: number | null, slowestMs: number | null): number {
  if (ms == null || slowestMs == null || slowestMs <= 0) return 0;
  return Math.max(6, Math.min(100, Math.round((ms / slowestMs) * 100)));
}

export type TokenRatio = {
  input: number;
  output: number;
};

export function tokenRatio(input?: number | null, output?: number | null): TokenRatio | null {
  const inputTokens = input != null && Number.isFinite(input) && input > 0 ? input : 0;
  const outputTokens = output != null && Number.isFinite(output) && output > 0 ? output : 0;
  const total = inputTokens + outputTokens;
  if (total <= 0) return null;
  const inputShare = Math.round((inputTokens / total) * 100);
  return { input: inputShare, output: 100 - inputShare };
}

export function requestRowKey(request: RequestLog | RequestLiveRow, index = 0): string {
  if (isLiveRequest(request)) return request.live_id;

  return `${request.id ?? request.request_id ?? ''}:${request.created_at}:${index}`;
}

export function modelMonogram(model: string): string {
  const segment = model.split('/').pop() ?? model;
  const letters = segment.replace(/[^\p{L}\p{N}]/gu, '');
  if (!letters) return '—';
  return letters.slice(0, 2).toUpperCase();
}

export function modelAccent(value: string, buckets = 6): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) % 1_000_003;
  }
  return ((hash % buckets) + buckets) % buckets;
}

export type RequestFilterKey = 'api_key_id' | 'model' | 'provider_id' | 'status';

export type AppliedRequestFilter = {
  key: RequestFilterKey;
  label: string;
  value: string;

  title?: string;
};

export type RequestFilterLabels = {
  api_key_id?: string;
  provider_id?: string;
};

export function appliedRequestFilters(
  filters: RequestLogFilters,
  tr: Translate,
  labels: RequestFilterLabels = {},
): AppliedRequestFilter[] {
  const entries: AppliedRequestFilter[] = [];
  const apiKey = filters.api_key_id?.trim();
  if (apiKey) {

    const unknown = apiKey.toLowerCase() === 'unknown';
    const name = unknown ? '' : labels.api_key_id?.trim() ?? '';
    entries.push({
      key: 'api_key_id',
      label: tr('API key ID'),
      value: unknown ? tr('Unknown key') : name || apiKey,
      ...(name ? { title: apiKey } : {}),
    });
  }
  const provider = filters.provider_id?.trim();
  if (provider) {
    const name = labels.provider_id?.trim() || provider;
    entries.push({
      key: 'provider_id',
      label: tr('Provider ID'),
      value: name,
      ...(name === provider ? {} : { title: provider }),
    });
  }
  const model = filters.model?.trim();
  if (model) entries.push({ key: 'model', label: tr('Requested model'), value: model });
  if (filters.status === 'success') {
    entries.push({ key: 'status', label: tr('Outcome'), value: tr('Successful') });
  } else if (filters.status === 'failure') {
    entries.push({ key: 'status', label: tr('Outcome'), value: tr('Failed') });
  }
  return entries;
}

export function clearedRequestFilter(
  filters: RequestLogFilters,
  key: RequestFilterKey,
): RequestLogFilters {
  return { ...filters, [key]: '' };
}

export function sameRequestFilters(left: RequestLogFilters, right: RequestLogFilters): boolean {
  return (
    (left.api_key_id ?? '').trim() === (right.api_key_id ?? '').trim() &&
    (left.model ?? '').trim() === (right.model ?? '').trim() &&
    (left.provider_id ?? '').trim() === (right.provider_id ?? '').trim() &&
    (left.status ?? '') === (right.status ?? '')
  );
}
