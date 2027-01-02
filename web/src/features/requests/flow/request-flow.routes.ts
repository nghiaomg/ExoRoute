import type { GatewayCombo, RequestLiveRow, RequestStatistics } from '../../../lib/types';
import type { FlowProvider } from './request-flow.model';

export const DIRECT = 'direct';
export const MORE_COMBOS = 'more-combos';
export const MORE_PROVIDERS = 'more';
const MAX_COMBO_DEPTH = 5;

type RouteRows = RequestStatistics['route_breakdown'];
type LiveRoute = Pick<RequestLiveRow, 'route_alias' | 'provider_id'>;

export interface FlowCombo {
  id: string;
  name: string;
  requests: number;
  active: number;
  successRate: number | null;
  providerIds: string[];
}

function comboProviderIds(combo: GatewayCombo, byId: ReadonlyMap<string, GatewayCombo>, seen: Set<string>, depth: number): string[] {
  if (seen.has(combo.id) || depth > MAX_COMBO_DEPTH) return [];
  seen.add(combo.id);
  return combo.targets.filter((target) => target.enabled).flatMap((target) => {
    const nested = target.combo_id ? byId.get(target.combo_id) : undefined;
    if (nested) return comboProviderIds(nested, byId, seen, depth + 1);
    return target.provider_id ? [target.provider_id] : [];
  });
}

/** Combos that carried traffic, ranked by live streams, then requests. */
export function flowCombos(combos: readonly GatewayCombo[], rows: RouteRows, liveRows: readonly LiveRoute[]): FlowCombo[] {
  const byId = new Map(combos.map((combo) => [combo.id, combo]));
  return combos.map((combo) => {
    const matches = (alias: string | undefined) => alias === combo.name || alias === combo.id;
    const traffic = rows.filter((row) => matches(row.route_alias));
    const requests = traffic.reduce((sum, row) => sum + row.requests, 0);
    const successes = traffic.reduce((sum, row) => sum + row.successes, 0);
    return {
      id: combo.id,
      name: combo.name,
      requests,
      active: liveRows.filter((row) => matches(row.route_alias)).length,
      successRate: requests > 0 ? (successes / requests) * 100 : null,
      providerIds: [...new Set(comboProviderIds(combo, byId, new Set(), 0))],
    };
  }).filter((combo) => combo.requests > 0 || combo.active > 0)
    .sort((left, right) => right.active - left.active || right.requests - left.requests || left.name.localeCompare(right.name));
}

export interface FlowLink {
  from: string;
  to: string;
  active: boolean;
}

export interface FlowLinkSources {
  combos: readonly FlowCombo[];
  shownCombos: readonly FlowCombo[];
  providers: readonly FlowProvider[];
  shownProviders: readonly FlowProvider[];
  liveRows: readonly LiveRoute[];
}

/** The tier between the gateway and the providers, and its links to them; empty without combo traffic. */
export function flowRoutes(sources: FlowLinkSources): { tier: string[]; links: FlowLink[] } {
  if (sources.combos.length === 0) return { tier: [], links: [] };
  const shownCombos = new Set(sources.shownCombos.map((combo) => combo.id));
  const shownProviders = new Set(sources.shownProviders.map((provider) => provider.id));
  const known = new Set(sources.providers.map((provider) => provider.id));
  const comboNode = (id: string) => shownCombos.has(id) ? `c:${id}` : MORE_COMBOS;
  const providerNode = (id: string) => shownProviders.has(id) ? `p:${id}` : MORE_PROVIDERS;
  const links = new Map<string, FlowLink>();
  const link = (from: string, provider: string, active: boolean) => {
    const to = providerNode(provider);
    const key = `${from}>${to}`;
    links.set(key, { from, to, active: active || (links.get(key)?.active ?? false) });
  };

  for (const combo of sources.combos) {
    for (const id of combo.providerIds) if (known.has(id)) link(comboNode(combo.id), id, false);
  }
  let direct = false;
  for (const row of sources.liveRows) {
    const combo = sources.combos.find((item) => item.name === row.route_alias || item.id === row.route_alias);
    direct ||= !combo;
    if (row.provider_id && known.has(row.provider_id)) link(combo ? comboNode(combo.id) : DIRECT, row.provider_id, true);
  }
  const reached = new Set([...links.values()].map((item) => item.to));
  for (const provider of sources.providers) {
    if (!reached.has(providerNode(provider.id))) link(DIRECT, provider.id, false);
  }
  direct ||= [...links.values()].some((item) => item.from === DIRECT);
  return {
    tier: [
      ...sources.shownCombos.map((combo) => `c:${combo.id}`),
      ...(sources.combos.length > sources.shownCombos.length ? [MORE_COMBOS] : []),
      ...(direct ? [DIRECT] : []),
    ],
    links: [...links.values()],
  };
}
