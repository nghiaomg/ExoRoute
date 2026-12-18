import type { Collection, ComboProviderOptionPage, GatewayCombo } from '../types';
import { collection, request } from './core';

/** Backed by the combo strategy enum on the admin API. */
export type ComboStrategy = 'priority' | 'weighted' | 'lowest_cost' | 'lowest_latency';

export const COMBO_STRATEGIES: Array<{ value: ComboStrategy; label: string }> = [
  { value: 'priority', label: 'Priority' },
  { value: 'weighted', label: 'Weighted' },
  { value: 'lowest_cost', label: 'Lowest Cost' },
  { value: 'lowest_latency', label: 'Lowest Latency' },
];

export const WEIGHT_MIN = 1;
export const WEIGHT_MAX = 1000;
export const WEIGHT_DEFAULT = 100;

/** Bound the draft value before it reaches the API; blank/invalid means default. */
export function normalizeWeight(value: number): number {
  if (!Number.isFinite(value)) return WEIGHT_DEFAULT;
  return Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, Math.round(value)));
}

export const comboApi = {
// The list endpoint paginates (default page 200). Follow next_cursor so the
// dashboard never silently shows only the first page of combos. Corrupt
// records the server skipped are returned alongside, never dropped quietly.
combosWithSkipped: async (signal?: AbortSignal): Promise<{ combos: GatewayCombo[]; skippedIds: string[] }> => {
  const all: GatewayCombo[] = [];
  const skippedIds: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page += 1) {
    const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const payload = await request<Collection<GatewayCombo> & { next_cursor?: string | null; skipped_ids?: string[] }>(`/combos${suffix}`, signal ? { signal } : {});
    all.push(...collection(payload, 'combos'));
    if (Array.isArray(payload.skipped_ids)) skippedIds.push(...payload.skipped_ids);
    const next = (payload as { next_cursor?: string | null }).next_cursor;
    if (!next) break;
    cursor = next;
  }
  return { combos: all, skippedIds };
},
combos: async (signal?: AbortSignal) => (await comboApi.combosWithSkipped(signal)).combos,
comboProviderOptions: (cursor?: string, signal?: AbortSignal) => request<ComboProviderOptionPage>(`/combos/provider-options${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, signal ? { signal } : {}),
// `idempotencyKey` makes a create retryable after a lost response: the
// server replays the first result instead of colliding on the slug id.
createCombo: (combo: Omit<GatewayCombo, 'id'>, idempotencyKey?: string) => request<{ ok: boolean; id: string; combo_id: string }>('/combos', { method: 'POST', body: JSON.stringify(idempotencyKey ? { ...combo, idempotency_key: idempotencyKey } : combo) }),
importCombos: (batch: Array<Omit<GatewayCombo, 'id'>>, idempotencyKey: string) => request<{ ok: boolean; created: number; ids: string[] }>('/combos/import', { method: 'POST', body: JSON.stringify({ idempotency_key: idempotencyKey, combos: batch }) }),
// Full-replace update. Callers must echo the combo's last `updated_at` as
// `expected_updated_at` so a concurrent save surfaces as a 409 conflict.
updateCombo: (id: string, combo: Partial<GatewayCombo>) => request<{ ok: boolean }>(`/combos/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(combo) }),
setComboEnabled: (id: string, enabled: boolean, expectedUpdatedAt?: string) => request<{ ok: boolean; updated_at?: string }>(`/combos/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ enabled, ...(expectedUpdatedAt ? { expected_updated_at: expectedUpdatedAt } : {}) }) }),
deleteCombo: (id: string) => request<void>(`/combos/${encodeURIComponent(id)}`, { method: 'DELETE' }),
// Legacy aliases remain available for clients that still call /routes.
};
