import type {
  GatewayApiKey,
  GatewayApiKeyPage,
  GatewayApiKeyScopeInput,
  GatewayApiKeyStatistics,
  GatewayApiKeySummaries,
  RequestStatistics,
} from '../types';
import { getIntlLocale, type Locale } from '../i18n';
import { parseUtcTimestamp } from '../format';
import { TRANSFER_API_REQUEST_TIMEOUT_MS, getAdminAccessToken, request } from './core';

export type ApiKeyExportFormat = 'csv' | 'json';
export type ApiKeyExportRange = '24h' | '7d' | '30d';

/** Optional budget/expiry fields compatible with the admin API. */
export interface ApiKeyBudgetFields {
  max_cost_micro_usd?: number | null;
  expires_at?: string | null;
}

export type ApiKeyExtendedScopeInput = GatewayApiKeyScopeInput & ApiKeyBudgetFields;

export function usdToMicros(value: string | number | null | undefined): number | null {
  if (value == null || (typeof value === 'string' && value.trim() === '')) return null;
  const amount = typeof value === 'number' ? value : Number(value.trim());
  // Invalid input must not silently drop the cap: throw so callers surface
  // a validation error instead of submitting an unlimited budget. Zero is
  // rejected too: the backend treats a cap of 0 as out of range, and an
  // empty field already means “no limit”.
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Invalid budget amount.');
  const micros = Math.round(amount * 1_000_000);
  if (micros <= 0) throw new Error('Invalid budget amount.');
  return micros;
}

export function microsToUsd(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '';
  // Render up to 6 decimal places so reopening an edit never rounds a cap
  // such as $1.234567 down to $1.23 and silently changes it on save.
  const formatted = (value / 1_000_000).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return formatted;
}

export function isoToLocalInput(value: string | null | undefined): string {
  if (!value) return '';
  const date = parseUtcTimestamp(value);
  if (Number.isNaN(date.getTime())) return '';
  const offset = date.getTimezoneOffset() * 60_000;
  // append seconds so an expiry carrying them round-trips unchanged
  return new Date(date.getTime() - offset).toISOString().slice(0, 19);
}

export function localInputToIso(value: string): string | null {
  if (!value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('Invalid expiration date.');
  return date.toISOString();
}

export function formatUsd(micros: number | null | undefined, locale?: Locale): string {
  if (micros == null || !Number.isFinite(micros)) return '—';
  const intlLocale = locale ? getIntlLocale(locale) : 'en-US';
  return new Intl.NumberFormat(intlLocale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(micros / 1_000_000);
}

export const apiKeyApi = {
  allApiKeys: async (query: { q?: string; range?: RequestStatistics['range'] } = {}, signal?: AbortSignal): Promise<GatewayApiKey[]> => {
    const all: GatewayApiKey[] = [];
    const seen = new Set<string>();
    let cursor: string | null = null;
    do {
      const page = await apiKeyApi.apiKeys({ cursor, q: query.q, range: query.range }, signal);
      for (const key of page.api_keys) {
        if (!seen.has(key.id)) { seen.add(key.id); all.push(key); }
      }
      cursor = page.next_cursor ?? null;
    } while (cursor);
    return all;
  },
  apiKeys: (query: { cursor?: string | null; q?: string; range?: RequestStatistics['range'] } = {}, signal?: AbortSignal) => {
    const params = new URLSearchParams({ limit: '50' });
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.q?.trim()) params.set('q', query.q.trim());
    if (query.range) params.set('range', query.range);
    return request<GatewayApiKeyPage>(
      `/api-keys?${params.toString()}`,
      signal ? { signal } : {},
    );
  },
  apiKeySummaries: async (ids: string[], range: RequestStatistics['range'], signal?: AbortSignal): Promise<GatewayApiKeySummaries> => {
    const keys: GatewayApiKeySummaries['keys'] = [];
    // Batches run two at a time so a large key set still loads promptly,
    // while a single failed batch can be reported without discarding the
    // batches that already succeeded (the caller keeps prior metrics).
    const batches: string[][] = [];
    for (let index = 0; index < ids.length; index += 50) batches.push(ids.slice(index, index + 50));
    let failure: unknown = null;
    const fetchBatch = async (batch: string[]): Promise<void> => {
      if (failure) return;
      try {
        const summaries = await request<GatewayApiKeySummaries>(
          `/api-keys/statistics?range=${range}&ids=${batch.map(encodeURIComponent).join(',')}`,
          signal ? { signal } : {},
        );
        keys.push(...summaries.keys);
      } catch (cause) {
        if (signal?.aborted) throw cause;
        failure = cause;
      }
    };
    for (let index = 0; index < batches.length; index += 2) {
      await Promise.all(batches.slice(index, index + 2).map(fetchBatch));
      if (failure || signal?.aborted) break;
    }
    if (failure || signal?.aborted) {
      const error = failure instanceof Error ? failure : new Error('Could not load API key summaries.');
      throw error;
    }
    return { range, keys };
  },
  apiKeyStatistics: (id: string, range: RequestStatistics['range'], signal?: AbortSignal) =>
    request<GatewayApiKeyStatistics>(
      `/api-keys/${encodeURIComponent(id)}/statistics?range=${range}`,
      signal ? { signal } : {},
    ),
  createApiKey: (name: string, scope?: ApiKeyExtendedScopeInput, stepUpToken?: string) =>
    request<GatewayApiKey & { key: string; warning: string }>('/api-keys', {
      method: 'POST',
      body: JSON.stringify(scope ? { name, ...scope } : { name }),
      ...(stepUpToken ? { headers: { 'x-exoroute-step-up': stepUpToken } } : {}),
    }),
  /** Both scope lists are sent together; the backend rejects a partial update. */
  updateApiKey: (
    id: string,
    input: { name?: string; enabled?: boolean } & Partial<ApiKeyExtendedScopeInput>,
    stepUpToken?: string,
  ) =>
    request<GatewayApiKey>(`/api-keys/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
      ...(stepUpToken ? { headers: { 'x-exoroute-step-up': stepUpToken } } : {}),
    }),
  exportApiKey: async (id: string, format: ApiKeyExportFormat, range: ApiKeyExportRange): Promise<Blob> => {
    const params = new URLSearchParams({ format, range });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TRANSFER_API_REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(`/api/v1/admin/api-keys/${encodeURIComponent(id)}/export?${params.toString()}`, {
        credentials: 'same-origin',
        signal: controller.signal,
        headers: { Authorization: `Bearer ${getAdminAccessToken()}` },
      });
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) throw new Error(`Export failed with status ${response.status}`);
    return response.blob();
  },
  exportApiKeyWithStatus: async (id: string, format: ApiKeyExportFormat, range: ApiKeyExportRange, cursor?: string): Promise<{ blob: Blob; truncated: boolean; nextCursor: string | null }> => {
    const params = new URLSearchParams({ format, range });
    if (cursor) params.set('cursor', cursor);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TRANSFER_API_REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(`/api/v1/admin/api-keys/${encodeURIComponent(id)}/export?${params.toString()}`, {
        credentials: 'same-origin',
        signal: controller.signal,
        headers: { Authorization: `Bearer ${getAdminAccessToken()}` },
      });
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) throw new Error(`Export failed with status ${response.status}`);
    return {
      blob: await response.blob(),
      truncated: response.headers.get('x-exoroute-export-truncated') === 'true',
      nextCursor: response.headers.get('x-exoroute-export-cursor'),
    };
  },
  /** Replaces the secret without changing the key id or scope. */
  rotateApiKey: (id: string, stepUpToken?: string) =>
    request<GatewayApiKey & { key: string; token?: string }>(
      `/api-keys/${encodeURIComponent(id)}/rotate`,
      { method: 'POST', ...(stepUpToken ? { headers: { 'x-exoroute-step-up': stepUpToken } } : {}) },
    ),
  deleteApiKey: (id: string, stepUpToken?: string) => request<void>(`/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE', ...(stepUpToken ? { headers: { 'x-exoroute-step-up': stepUpToken } } : {}) }),
};
