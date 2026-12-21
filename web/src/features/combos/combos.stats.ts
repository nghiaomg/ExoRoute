

import type { GatewayCombo, RouteBreakdown } from '../../lib/types';

export function strategyLabel(strategy: string): string {
  return strategy === 'round_robin' ? 'round-robin' : strategy;
}

export function comboUsage(routeStats: ReadonlyMap<string, RouteBreakdown>, combo: GatewayCombo): RouteBreakdown | null {
  const stable = routeStats.get(combo.id);
  const legacy = combo.id === combo.name ? undefined : routeStats.get(combo.name);
  if (!legacy || (legacy.route_id && legacy.route_id !== legacy.route_alias)) return stable ?? null;
  if (!stable) return legacy;
  const requests = stable.requests + legacy.requests;
  const successes = stable.successes + legacy.successes;
  const average = stable.average_latency_ms != null && legacy.average_latency_ms != null && requests
    ? (stable.average_latency_ms * stable.requests + legacy.average_latency_ms * legacy.requests) / requests
    : undefined;
  return { ...stable, requests, successes, failures: stable.failures + legacy.failures, success_rate: requests ? 100 * successes / requests : 0, average_latency_ms: average };
}

export function successPct(routeStats: ReadonlyMap<string, RouteBreakdown>, combo: GatewayCombo): number | null {
  const usage = comboUsage(routeStats, combo);
  if (!usage || !usage.requests) return null;
  return Math.round(usage.success_rate);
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

export interface RouteStatsSnapshot {
  routeStats: Map<string, RouteBreakdown>;
  routeBreakdownTruncated: boolean;
  routeBreakdownAvailable: boolean;
  routeStatisticsUnavailable: boolean;
  routeBreakdownComplete: boolean;
}

export function routeStatsSnapshot(input: { route_breakdown?: Array<{ route_alias: string } & RouteBreakdown>; route_breakdown_truncated?: boolean; route_breakdown_incomplete?: boolean; complete?: boolean; aggregation_current?: boolean } | null): RouteStatsSnapshot {
  const map = new Map<string, RouteBreakdown>();
  for (const row of input?.route_breakdown ?? []) map.set(row.route_id || row.route_alias, row);
  return {
    routeStats: map,
    routeBreakdownTruncated: input?.route_breakdown_truncated ?? false,
    routeBreakdownAvailable: input !== null && !input.route_breakdown_incomplete,
    routeStatisticsUnavailable: input === null,
    routeBreakdownComplete: input !== null && Boolean(input.complete) && Boolean(input.aggregation_current),
  };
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
    accepted_protocols: combo.accepted_protocols?.length ? combo.accepted_protocols : ["chat_completions", "responses", "messages"] as GatewayCombo["accepted_protocols"],
    enabled: false,
    targets: combo.targets.map((t) => ({ ...t })),
  };
}
