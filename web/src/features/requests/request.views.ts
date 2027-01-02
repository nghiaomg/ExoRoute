import { storageGet, storageSetBestEffort } from '../../lib/browser/storage';
import type { RequestLog, RequestLiveRow, RequestLogFilters } from '../../lib/types';
import type { RangeFilter, StatusFilter } from './requests.store';

/** Every filter of the requests page, as saved and shared. */
export interface RequestView {
  search: string;
  status: StatusFilter;
  provider: string;
  model: string;
  key: string;
  endpoint: string;
  range: RangeFilter;
  minDuration: string;
  minCost: string;
  failover: boolean;
}

export interface SavedRequestView {
  name: string;
  query: string;
}

const STORAGE_KEY = 'exoroute:requests:saved_views';
const MAX_SAVED = 20;
const MAX_CHARS = 256;
const STATUSES: readonly StatusFilter[] = ['all', 'success', 'failure', '2xx', '4xx', '5xx', 'live'];
const RANGES: readonly RangeFilter[] = ['24h', '7d', '30d', 'all'];

const TEXT_PARAMS = [
  ['q', 'search'], ['provider', 'provider'], ['model', 'model'], ['key', 'key'], ['min_ms', 'minDuration'], ['min_cost', 'minCost'],
] as const;

const EMPTY_VIEW: RequestView = {
  search: '', status: 'all', provider: '', model: '', key: '', endpoint: 'all', range: 'all', minDuration: '', minCost: '', failover: false,
};

export function viewToQuery(view: RequestView): string {
  const params = new URLSearchParams();
  for (const [param, field] of TEXT_PARAMS) if (view[field]) params.set(param, view[field]);
  if (view.status !== 'all') params.set('status', view.status);
  if (view.endpoint !== 'all') params.set('endpoint', view.endpoint);
  if (view.range !== 'all') params.set('range', view.range);
  if (view.failover) params.set('failover', '1');
  return params.toString();
}

/** `null` when the query names no filter. Unknown values are ignored. */
export function viewFromQuery(query: string): RequestView | null {
  const params = new URLSearchParams(query);
  const view = { ...EMPTY_VIEW };
  for (const [param, field] of TEXT_PARAMS) view[field] = (params.get(param) ?? '').slice(0, MAX_CHARS);
  view.status = STATUSES.find((value) => value === params.get('status')) ?? 'all';
  view.range = RANGES.find((value) => value === params.get('range')) ?? 'all';
  view.endpoint = (params.get('endpoint') ?? 'all').slice(0, MAX_CHARS);
  view.failover = params.get('failover') === '1';
  return viewToQuery(view) ? view : null;
}

function positive(value: string): number | undefined {
  const parsed = Number(value);
  return value.trim() && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function requestThresholds(input: { minDuration: string; minCost: string; failover: boolean }): Pick<RequestLogFilters, 'min_duration_ms' | 'min_cost_micro_usd' | 'failover'> {
  const duration = positive(input.minDuration);
  const cost = positive(input.minCost);
  return {
    min_duration_ms: duration === undefined ? undefined : Math.round(duration),
    min_cost_micro_usd: cost === undefined ? undefined : Math.round(cost * 1_000_000),
    failover: input.failover || undefined,
  };
}

/** Live rows have no final cost or attempt count, so thresholds exclude them. */
export function matchesThresholds(row: RequestLog | RequestLiveRow, thresholds: ReturnType<typeof requestThresholds>): boolean {
  const finished = row as Partial<RequestLog>;
  if (thresholds.min_duration_ms !== undefined && !((finished.duration_ms ?? -1) >= thresholds.min_duration_ms)) return false;
  if (thresholds.min_cost_micro_usd !== undefined && !((finished.cost_micro_usd ?? -1) >= thresholds.min_cost_micro_usd)) return false;
  return !thresholds.failover || (finished.attempts ?? 0) > 1;
}

export function loadSavedViews(): SavedRequestView[] {
  try {
    const parsed: unknown = JSON.parse(storageGet(STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SavedRequestView => typeof item?.name === 'string' && typeof item?.query === 'string')
      .slice(0, MAX_SAVED);
  } catch {
    return [];
  }
}

/** Saves under `name`, replacing a view of the same name; newest first. */
export function withSavedView(views: readonly SavedRequestView[], name: string, query: string): SavedRequestView[] {
  return [{ name: name.slice(0, MAX_CHARS), query }, ...views.filter((view) => view.name !== name)].slice(0, MAX_SAVED);
}

export function storeSavedViews(views: readonly SavedRequestView[]): void {
  storageSetBestEffort(STORAGE_KEY, JSON.stringify(views));
}
