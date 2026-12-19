

import type { GatewayCombo, RouteBreakdown } from '../../lib/types';

export function strategyLabel(strategy: string): string {
  return strategy === 'round_robin' ? 'round-robin' : strategy;
}

export function comboUsage(routeStats: ReadonlyMap<string, RouteBreakdown>, combo: GatewayCombo): RouteBreakdown | null {
  return routeStats.get(combo.name) ?? null;
}

export function successPct(routeStats: ReadonlyMap<string, RouteBreakdown>, combo: GatewayCombo): number | null {
  const usage = comboUsage(routeStats, combo);
  if (!usage || !usage.requests) return null;
  return Math.round(usage.success_rate);
}

export function filteredCombos(combos: readonly GatewayCombo[], search: string, strategyFilter: string, statusFilter = 'all'): GatewayCombo[] {
  const q = search.trim().toLowerCase();
  return combos.filter((c) => {
    if (strategyFilter !== 'all' && c.strategy !== strategyFilter) return false;
    if (statusFilter === 'on' && c.enabled === false) return false;
    if (statusFilter === 'off' && c.enabled !== false) return false;
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || c.targets.some((t) => t.model.toLowerCase().includes(q));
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
  for (const row of input?.route_breakdown ?? []) map.set(row.route_alias, row);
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

export function duplicatePayload(combo: GatewayCombo): Omit<GatewayCombo, "id"> {
  return {
    name: combo.name + "-copy",
    strategy: combo.strategy,
    retry_until_success: combo.retry_until_success === true,
    accepted_protocols: combo.accepted_protocols?.length ? combo.accepted_protocols : ["chat_completions", "responses", "messages"] as GatewayCombo["accepted_protocols"],
    enabled: true,
    targets: combo.targets.map((t) => ({ ...t })),
  };
}
