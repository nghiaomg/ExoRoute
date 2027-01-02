import type { GatewayCombo } from '../../lib/types';

export function strategyLabel(strategy: string): string {
  return strategy === 'round_robin' ? 'round-robin' : strategy;
}

export function filteredCombos(combos: readonly GatewayCombo[], search: string, strategyFilter: string, statusFilter = 'all', providers: ReadonlyMap<string, string> = new Map()): GatewayCombo[] {
  const fold = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
  const q = fold(search.trim());
  return combos.filter((c) => {
    if (strategyFilter !== 'all' && c.strategy !== strategyFilter) return false;
    if (statusFilter === 'on' && c.enabled === false) return false;
    if (statusFilter === 'off' && c.enabled !== false) return false;
    if (!q) return true;
    return [c.name, c.description ?? '', c.strategy].some((value) => fold(value).includes(q))
      || c.targets.some((t) => [t.model, t.provider_id, providers.get(t.provider_id) ?? '', t.combo_id ?? ''].some((value) => fold(value).includes(q)));
  });
}

export function targetLabel(target: { provider_id: string; model: string; combo_id?: string | null }, providerNameById: ReadonlyMap<string, string>, translate: (key: string, vars?: Record<string, string | number>) => string): string {
  if (target.combo_id) return translate('combo · {id}', { id: target.combo_id });
  const provider = providerNameById.get(target.provider_id) ?? target.provider_id;
  return provider + ' · ' + (target.model || '—');
}

export function flippedCombos(combos: readonly GatewayCombo[], combo: GatewayCombo, enabled: boolean): GatewayCombo[] {
  return combos.map((c) => (c.id === combo.id ? { ...c, enabled } : c));
}

export function duplicatePayload(combo: GatewayCombo, combos: readonly GatewayCombo[]): Omit<GatewayCombo, "id"> {
  const names = new Set(combos.map(({ name }) => name));
  let ordinal = 1;
  let name: string;
  do {
    const suffix = ordinal === 1 ? '-copy' : `-copy-${ordinal}`;
    name = [...combo.name].slice(0, 60 - suffix.length).join('').trimEnd() + suffix;
    ordinal += 1;
  } while (names.has(name));
  return {
    name,
    description: combo.description,
    strategy: combo.strategy,
    retry_until_success: combo.retry_until_success === true,
    quota_reserve_percent: combo.quota_reserve_percent ?? null,
    quota_avoid_percent: combo.quota_avoid_percent ?? null,
    quota_prefer_reset: combo.quota_prefer_reset === true,
    accepted_protocols: combo.accepted_protocols?.length ? combo.accepted_protocols : ["chat_completions", "responses", "messages"] as GatewayCombo["accepted_protocols"],
    enabled: false,
    targets: combo.targets.map((t) => ({ ...t })),
  };
}
