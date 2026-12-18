//! Pure target-draft helpers for the combo editor. Moved out of
//! combos.store.svelte.ts so the store keeps only reactive state,
//! fetching, and dialog lifecycle.

import { normalizeWeight, WEIGHT_DEFAULT } from '../../lib/api';
import type { TargetDraft } from './combos.store.svelte';

export function rowColumns(strategy: string, kind: string): string {
  if (strategy === 'weighted') {
    return kind === 'combo'
      ? 'grid-cols-[26px_minmax(240px,1fr)_72px_auto_32px]'
      : 'grid-cols-[26px_minmax(200px,0.8fr)_minmax(220px,1fr)_72px_auto_32px]';
  }
  return kind === 'combo'
    ? 'grid-cols-[26px_minmax(240px,1fr)_auto_32px]'
    : 'grid-cols-[26px_minmax(200px,0.8fr)_minmax(220px,1fr)_auto_32px]';
}

export function reorderTargets<T extends { key: number }>(targets: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= targets.length || to >= targets.length) return [...targets];
  const next = [...targets];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function buildComboTargets(drafts: readonly TargetDraft[], strategy: string) {
  return drafts
    .filter((t) => (t.kind === 'provider' && t.providerId && t.model.trim()) || (t.kind === 'combo' && t.comboId))
    .map((t, index) => {
      const target = t.kind === 'combo'
        ? { combo_id: t.comboId, provider_id: '', model: '', priority: index + 1, enabled: t.enabled }
        : { provider_id: t.providerId, model: t.model.trim(), priority: index + 1, enabled: t.enabled };
      // Weight belongs to provider targets only: the backend rejects a
      // weight on a nested-combo target, so attaching one here would make
      // every weighted combo containing a nested combo unsavable.
      return strategy === 'weighted' && t.kind === 'provider'
        ? { ...target, weight: normalizeWeight(t.weight) }
        : target;
    });
}

export function nextTargetAfterSelection(
  drafts: readonly TargetDraft[],
  key: number,
  kind: 'provider' | 'combo',
  providerId: string,
  comboId: string,
): TargetDraft[] {
  return drafts.map((draft) => {
    if (draft.key !== key) return draft;
    if (draft.kind === kind && kind === 'provider' && draft.providerId === providerId) return draft;
    return { ...draft, kind, providerId, model: '', comboId };
  });
}

export function targetsFromCombo(targets: readonly { combo_id?: string | null; provider_id: string; model: string; enabled: boolean; weight?: number | null }[], allocateKey: () => number): TargetDraft[] {
  return targets.map((t) => ({
    key: allocateKey(),
    kind: t.combo_id ? "combo" : "provider",
    providerId: t.provider_id,
    model: t.model,
    comboId: t.combo_id ?? "",
    enabled: t.enabled,
    weight: normalizeWeight(t.weight ?? WEIGHT_DEFAULT),
  }));
}
