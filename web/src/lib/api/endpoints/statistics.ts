import type { RequestStatistics, TrafficRange, TrafficSeries } from '../../types';
import { request } from '../core';

export const statisticsApi = {
  traffic: (range: TrafficRange, signal: AbortSignal) => {
    const query: Record<string, string> = 'range' in range ? { range: range.range } : { start: String(range.start), end: String(range.end) };
    return request<TrafficSeries>(`/statistics/traffic?${new URLSearchParams(query)}`, { signal });
  },
  statistics: (range: RequestStatistics['range'], signal?: AbortSignal) =>
    request<RequestStatistics>(`/statistics?range=${range}`, signal ? { signal } : {}),
};
