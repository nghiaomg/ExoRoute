import type { DashboardPayload, Overview, RequestLiveConnectionState, RequestLiveEvent, RequestStatistics, UpstreamLiveSnapshot } from '../types';
import { adminSseDependencies, request } from './core';
import { streamRequestLiveEvents, streamUpstreamLiveEvents } from '../sseClient';

export const overviewApi = {
overview: () => request<Overview>('/overview'),
dashboard: (range: RequestStatistics['range'] = '1d', signal?: AbortSignal) =>
  request<DashboardPayload>(`/overview/dashboard?range=${range}`, signal ? { signal, force: true } : { force: true }),
streamUpstreamLive: (onSnapshot: (snapshot: UpstreamLiveSnapshot) => void, signal: AbortSignal) => streamUpstreamLiveEvents(onSnapshot, signal, adminSseDependencies),
streamRequestLive: (
  onEvent: (event: RequestLiveEvent) => void,
  signal: AbortSignal,
  onStatus?: (state: RequestLiveConnectionState) => void,
) => streamRequestLiveEvents(onEvent, signal, adminSseDependencies, onStatus),
};



