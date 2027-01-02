import type { RequestLiveEvent, RequestLiveRow } from '../../../lib/types';

export const FAILOVER_VISIBLE_MS = 60_000;
const MAX_FAILOVERS = 5;

export interface FlowFailover {
  liveId: string;
  route: string;
  from: string;
  to: string;
  at: number;
}

/** A live request that moves to another provider has failed over from the previous one. */
export function trackFailover(
  failovers: FlowFailover[],
  rows: ReadonlyMap<string, RequestLiveRow>,
  event: RequestLiveEvent,
  now: number,
): FlowFailover[] {
  if (event.type !== 'updated' || !event.provider_id) return failovers;
  const row = rows.get(event.live_id);
  if (!row?.provider_id || row.provider_id === event.provider_id) return failovers;
  const next = { liveId: event.live_id, route: row.route_alias ?? row.model, from: row.provider_id, to: event.provider_id, at: now };
  const kept = failovers.filter((item) => item.liveId !== next.liveId || item.from !== next.from);
  return [next, ...kept].slice(0, MAX_FAILOVERS);
}
