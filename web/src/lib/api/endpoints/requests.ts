import type { CapturedContent, RequestAnalysis, RequestLogFilters, RequestLogPage } from '../../types';
import { request } from '../core';

export const requestApi = {
  capture: (id: string, signal?: AbortSignal) =>
    request<CapturedContent>(`/requests/${encodeURIComponent(id)}/capture`, signal ? { signal } : {}),
  deleteCapture: (id: string) =>
    request<{ deleted: boolean }>(`/requests/${encodeURIComponent(id)}/capture`, { method: 'DELETE' }),
  analysis: (range: '24h' | '7d' | '30d', signal?: AbortSignal) =>
    request<RequestAnalysis>(`/requests/analysis?range=${range}`, signal ? { signal } : {}),
  requests: (filters: RequestLogFilters = {}, signal?: AbortSignal) => {
    const params = new URLSearchParams({ limit: String(filters.limit ?? 50) });
    if (filters.cursor) params.set('cursor', filters.cursor);
    if (filters.page !== undefined) params.set('page', String(filters.page));
    if (filters.client_protocol) params.set('client_protocol', filters.client_protocol);
    if (filters.api_key_id?.trim()) params.set('api_key_id', filters.api_key_id.trim());
    if (filters.model?.trim()) params.set('model', filters.model.trim());
    if (filters.route_id) params.set('route_id', filters.route_id);
    if (filters.route_alias) params.set('route_alias', filters.route_alias);
    if (filters.provider_id?.trim()) params.set('provider_id', filters.provider_id.trim());
    if (filters.status && filters.status !== 'all' && filters.status !== 'live') params.set('status', filters.status);
    if (filters.created_after) params.set('created_after', filters.created_after);
    if (filters.created_before) params.set('created_before', filters.created_before);
    if (filters.q?.trim()) params.set('q', filters.q.trim());
    if (filters.min_duration_ms) params.set('min_duration_ms', String(filters.min_duration_ms));
    if (filters.min_cost_micro_usd) params.set('min_cost_micro_usd', String(filters.min_cost_micro_usd));
    if (filters.failover) params.set('failover', 'true');
    return request<RequestLogPage>(`/requests?${params.toString()}`, signal ? { signal } : {});
  },
};
