import type { Collection, ComboPreview, ComboProviderOptionPage, ComboProtocol, GatewayCombo, Protocol } from '../types';
import { collection, request } from './core';

export type ComboStrategy = 'priority' | 'weighted' | 'lowest_cost' | 'lowest_latency' | 'highest_quota';

export const COMBO_STRATEGIES: Array<{ value: ComboStrategy; label: string }> = [
  { value: 'priority', label: 'Priority' },
  { value: 'weighted', label: 'Weighted' },
  { value: 'lowest_cost', label: 'Lowest Cost' },
  { value: 'lowest_latency', label: 'Lowest Latency' },
  { value: 'highest_quota', label: 'Highest Quota' },
];

export const COMBO_CLIENT_PROTOCOLS: ComboProtocol[] = ['chat_completions', 'responses', 'messages', 'google_generate_content'];
export const DEFAULT_ACCEPTED_PROTOCOLS: ComboProtocol[] = ['chat_completions', 'responses', 'messages'];

export const WEIGHT_MIN = 1;
export const WEIGHT_MAX = 1000;
export const WEIGHT_DEFAULT = 100;

export function normalizeWeight(value: number): number {
  if (!Number.isFinite(value)) return WEIGHT_DEFAULT;
  return Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, Math.round(value)));
}

export const comboApi = {
combos: async () => collection(await request<Collection<GatewayCombo> | Record<string, unknown>>('/combos'), 'combos'),
previewCombo: (id: string, protocol: Protocol, signal: AbortSignal) => request<ComboPreview>(`/combos/${encodeURIComponent(id)}/preview?protocol=${protocol}`, { signal }),
comboProviderOptions: (cursor?: string, signal?: AbortSignal) => request<ComboProviderOptionPage>(`/combos/provider-options${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, signal ? { signal } : {}),

createCombo: (combo: Omit<GatewayCombo, 'id'>, idempotencyKey?: string) => request<{ ok: boolean; id: string; combo_id: string }>('/combos', { method: 'POST', body: JSON.stringify(idempotencyKey ? { ...combo, idempotency_key: idempotencyKey } : combo) }),
importCombos: (batch: Array<Omit<GatewayCombo, 'id'>>, idempotencyKey: string) => request<{ ok: boolean; created: number; ids: string[] }>('/combos/import', { method: 'POST', body: JSON.stringify({ idempotency_key: idempotencyKey, combos: batch }) }),

updateCombo: (id: string, combo: Partial<GatewayCombo>) => request<{ ok: boolean }>(`/combos/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(combo) }),
setComboEnabled: (id: string, enabled: boolean, expectedUpdatedAt?: string) => request<{ ok: boolean; updated_at?: string }>(`/combos/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ enabled, ...(expectedUpdatedAt ? { expected_updated_at: expectedUpdatedAt } : {}) }) }),
deleteCombo: (id: string) => request<void>(`/combos/${encodeURIComponent(id)}`, { method: 'DELETE' }),

};
