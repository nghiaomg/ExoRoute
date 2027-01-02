import type { ProviderBreakdown } from '../../../lib/types';

export const COLLAPSED_PROVIDER_SLOTS = 4;

const CLIENT = { x: 0, width: 230 };
const GATEWAY = { x: 350, width: 260 };
const PROVIDER = { x: 780, width: 270 };
export const NODE_HEIGHT = 88;
const NODE_GAP = 12;
const TIER = { x: 710, width: 250 };
const TIER_SHIFT = 340;
const STACK = { width: 300, indent: 36, gap: 32, trunk: 16 };

export interface FlowProvider {
  id: string;
  name: string;
  requests: number;
  active: number;
  successRate: number | null;
  latencyMs: number | null;
  share: number | null;
}

export interface FlowSources {
  rows: readonly ProviderBreakdown[];
  configured: readonly { id: string; name: string; enabled: boolean }[];
  liveProviderIds: readonly (string | undefined)[];
  totalRequests: number;
}

export function flowProviders(sources: FlowSources): FlowProvider[] {
  const names = new Map(sources.configured.map((provider) => [provider.id, provider.name]));
  const active = new Map<string, number>();
  for (const id of sources.liveProviderIds) {
    if (id) active.set(id, (active.get(id) ?? 0) + 1);
  }
  const rows = new Map<string, ProviderBreakdown>();
  for (const row of sources.rows) {
    if (row.provider) rows.set(row.provider, row);
  }
  const ids = new Set([...rows.keys(), ...active.keys()]);
  if (ids.size === 0) {
    for (const provider of sources.configured) if (provider.enabled) ids.add(provider.id);
  }
  return [...ids].map((id) => {
    const row = rows.get(id);
    const requests = row?.requests ?? 0;
    return {
      id,
      name: names.get(id) ?? id,
      requests,
      active: active.get(id) ?? 0,
      successRate: requests > 0 ? row!.success_rate : null,
      latencyMs: requests > 0 ? row!.average_latency_ms : null,
      share: sources.totalRequests > 0 ? (requests / sources.totalRequests) * 100 : null,
    };
  }).sort((left, right) => right.active - left.active || right.requests - left.requests || left.name.localeCompare(right.name));
}

/** Items arrive ranked; collapsing keeps the top ranks and folds the rest into the last slot. */
export function visibleFlowProviders<Item>(
  providers: readonly Item[],
  expanded: boolean,
): { shown: Item[]; hidden: number } {
  if (expanded || providers.length <= COLLAPSED_PROVIDER_SLOTS) return { shown: [...providers], hidden: 0 };
  const shown = providers.slice(0, COLLAPSED_PROVIDER_SLOTS - 1);
  return { shown, hidden: providers.length - shown.length };
}

export interface FlowBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FlowLayout {
  client: FlowBox;
  gateway: FlowBox;
  tier: FlowBox[];
  targets: FlowBox[];
  width: number;
  height: number;
}

/** Narrow canvases stack the flow top to bottom, with every later tier hanging off a trunk below the gateway. */
function stackedLayout(targetIds: readonly string[], tierIds: readonly string[]): FlowLayout {
  const gatewayY = NODE_HEIGHT + STACK.gap;
  const first = gatewayY + NODE_HEIGHT + STACK.gap;
  const slot = (id: string, y: number) => ({ id, x: STACK.indent, y, width: STACK.width - STACK.indent, height: NODE_HEIGHT });
  const tier = tierIds.map((id, index) => slot(id, first + index * (NODE_HEIGHT + NODE_GAP)));
  const targetsFrom = tier.length ? tier[tier.length - 1].y + NODE_HEIGHT + STACK.gap : first;
  const targets = targetIds.map((id, index) => slot(id, targetsFrom + index * (NODE_HEIGHT + NODE_GAP)));
  const last = targets[targets.length - 1] ?? tier[tier.length - 1];
  return {
    client: { id: 'client', x: 0, y: 0, width: STACK.width, height: NODE_HEIGHT },
    gateway: { id: 'gateway', x: 0, y: gatewayY, width: STACK.width, height: NODE_HEIGHT },
    tier,
    targets,
    width: STACK.width,
    height: (last ?? { y: gatewayY }).y + NODE_HEIGHT,
  };
}

const columnHeight = (count: number) => Math.max(1, count) * (NODE_HEIGHT + NODE_GAP) - NODE_GAP;

export function flowLayout(targetIds: readonly string[], stacked = false, tierIds: readonly string[] = []): FlowLayout {
  if (stacked) return stackedLayout(targetIds, tierIds);
  const height = Math.max(columnHeight(targetIds.length), columnHeight(tierIds.length));
  const middle = (height - NODE_HEIGHT) / 2;
  const column = (ids: readonly string[], x: number, width: number) => ids.map((id, index) => (
    { id, x, width, y: (height - columnHeight(ids.length)) / 2 + index * (NODE_HEIGHT + NODE_GAP), height: NODE_HEIGHT }
  ));
  const providerX = PROVIDER.x + (tierIds.length ? TIER_SHIFT : 0);
  return {
    client: { id: 'client', ...CLIENT, y: middle, height: NODE_HEIGHT },
    gateway: { id: 'gateway', ...GATEWAY, y: middle, height: NODE_HEIGHT },
    tier: column(tierIds, TIER.x, TIER.width),
    targets: column(targetIds, providerX, PROVIDER.width),
    width: providerX + PROVIDER.width,
    height,
  };
}

export function flowEdgePath(from: FlowBox, to: FlowBox, stacked = false): string {
  if (stacked) {
    const bottom = from.y + from.height;
    const middle = to.y + to.height / 2;
    if (from.x > 0 && to.x === from.x) {
      const side = STACK.trunk / 4;
      return `M ${from.x} ${from.y + from.height / 2} C ${side} ${from.y + from.height / 2}, ${side} ${middle}, ${to.x} ${middle}`;
    }
    if (to.x <= from.x) {
      const startX = from.x + from.width / 2;
      const endX = to.x + to.width / 2;
      return `M ${startX} ${bottom} C ${startX} ${(bottom + to.y) / 2}, ${endX} ${(bottom + to.y) / 2}, ${endX} ${to.y}`;
    }
    const trunk = from.x + STACK.trunk;
    return `M ${trunk} ${bottom} C ${trunk} ${middle}, ${trunk} ${middle}, ${to.x} ${middle}`;
  }
  const startX = from.x + from.width;
  const startY = from.y + from.height / 2;
  const endX = to.x;
  const endY = to.y + to.height / 2;
  const bend = Math.max(40, Math.abs(endX - startX) / 2);
  return `M ${startX} ${startY} C ${startX + bend} ${startY}, ${endX - bend} ${endY}, ${endX} ${endY}`;
}
