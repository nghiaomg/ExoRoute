import { overviewApi, providerApi, requestApi, statisticsApi } from '../../lib/api';
import { pendingRequestSearch, showDashboardToast } from '../../lib/dashboard-ui';
import type { Provider, RequestLiveRow, RequestLog, RequestStatistics } from '../../lib/types';
import { parseUtcTimestamp, type Translate } from '../../lib/format';
import { isLiveRequest } from '../../lib/types';
import { applyRequestLiveEvent, createRequestLiveState, mergeFinishedRequests, requestIdentity } from './request.state';
import { requestOutcome, requestPageMetrics } from './request.metrics';
import { requestsCsvFilename, requestsToCsv } from './request.csv';
import { defaultColumnLayout, loadColumnLayout, moveRequestColumn, saveColumnLayout, type HideableRequestField, type RequestColumn, type RequestColumnLayout } from './request.visibility';
import { createStatisticsLiveRefresher } from './request.stats.refresh';

export type StatusFilter = 'all' | 'success' | 'failure' | '2xx' | '4xx' | '5xx' | 'live';
export type RangeFilter = '24h' | '7d' | '30d' | 'all';
export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';

export const RANGE_MS: Record<RangeFilter, number> = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000, all: 0 };
export const STATS_RANGE: Record<RangeFilter, RequestStatistics['range']> = { '24h': '1d', '7d': '7d', '30d': '30d', all: '30d' };
export const RANGE_LABEL: Record<RangeFilter, string> = { '24h': '24 hours', '7d': '7 days', '30d': '30 days', all: 'All' };
export const RANGE_OPTIONS: readonly RangeFilter[] = ['24h', '7d', '30d', 'all'];

type Row = RequestLog | RequestLiveRow;

export function createRequestsStore(tr: () => Translate, onConnectionChange: (state: ConnectionState) => void) {
  let rows = $state<Row[]>([]);
  let providers = $state<Provider[]>([]);
  let stats = $state<RequestStatistics | null>(null);
  let statsGeneration = 0;
  let statsAbort: AbortController | null = null;
  let loading = $state(true);
  let loadingMore = $state(false);
  let errorMessage = $state('');
  let generation = 0;
  let nextCursor = $state<string | null>(null);
  let cursorStack = $state<string[]>([]);
  let liveClock = $state(Date.now());
  let liveActive = $state(0);
  let search = $state('');
  let statusFilter = $state<StatusFilter>('all');
  let providerFilter = $state('');
  let modelFilter = $state('');
  let keyFilter = $state('');
  let endpointFilter = $state('all');
  let rangeFilter = $state<RangeFilter>('24h');
  let autoRefresh = $state(true);
  let columnLayout = $state(loadColumnLayout());
  let detailRow = $state<Row | null>(null);
  const liveState = createRequestLiveState();
  let liveAbort: AbortController | null = null;
  let liveTimer: ReturnType<typeof setInterval> | null = null;
  let unsubSearch: (() => void) | null = null;

  const providerNameById = $derived(new Map(providers.map((p) => [p.id, p.name])));
  const rangeStart = $derived(rangeFilter === 'all' ? 0 : Date.now() - RANGE_MS[rangeFilter]);
  const modelOptions = $derived([...new Set(rows.map((row) => row.model).filter(Boolean))].sort());
  const keyOptions = $derived([...new Map(rows.filter((row) => row.api_key_id).map((row) => [row.api_key_id, { id: row.api_key_id!, name: row.api_key_name || row.api_key_id! }])).values()].sort((a, b) => a.name.localeCompare(b.name)));
  const visibleRows = $derived.by(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      const created = parseUtcTimestamp(row.created_at).getTime();
      if (Number.isFinite(created) && created < rangeStart) return false;
      if (statusFilter === 'live' && !isLiveRequest(row)) return false;
      if ((statusFilter === '2xx' || statusFilter === '4xx' || statusFilter === '5xx') && isLiveRequest(row)) return false;
      if (statusFilter === '2xx' && !(row.status != null && row.status >= 200 && row.status < 300)) return false;
      if (statusFilter === '4xx' && !(row.status != null && row.status >= 400 && row.status < 500)) return false;
      if (statusFilter === '5xx' && !(row.status != null && row.status >= 500)) return false;
      if (statusFilter === 'success' && requestOutcome(row) !== 'success') return false;
      if (statusFilter === 'failure' && requestOutcome(row) !== 'failure') return false;
      if (modelFilter && row.model !== modelFilter) return false;
      if (keyFilter && row.api_key_id !== keyFilter) return false;
      if (endpointFilter !== 'all' && row.client_protocol !== endpointFilter) return false;
      if (!q) return true;
      const haystack = [row.model, row.route_alias, row.api_key_name, row.provider_id, providerNameById.get(row.provider_id ?? '')].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(q);
    });
  });
  const metrics = $derived(requestPageMetrics(visibleRows, liveClock));

  function setColumnLayout(layout: RequestColumnLayout): void {
    columnLayout = layout;
    saveColumnLayout(layout);
  }

  function toggleVisibleColumn(column: HideableRequestField): void {
    setColumnLayout({ ...columnLayout, hidden: { ...columnLayout.hidden, [column]: !columnLayout.hidden[column] } });
  }

  function moveColumn(column: RequestColumn, delta: -1 | 1): void {
    setColumnLayout({ ...columnLayout, order: moveRequestColumn(columnLayout.order, column, delta) });
  }

  function resetColumns(): void {
    setColumnLayout(defaultColumnLayout());
  }

  function clearFilters(): void {
    search = '';
    statusFilter = 'all';
    providerFilter = '';
    modelFilter = '';
    keyFilter = '';
    endpointFilter = 'all';
  }

  async function loadStatistics(range: RangeFilter = rangeFilter): Promise<void> {
    const requestGeneration = ++statsGeneration;
    statsAbort?.abort();
    const controller = new AbortController();
    statsAbort = controller;
    try {
      const result = await statisticsApi.statistics(STATS_RANGE[range], controller.signal);
      if (requestGeneration === statsGeneration && range === rangeFilter) stats = result;
    } catch {

    } finally {
      if (statsAbort === controller) statsAbort = null;
    }
  }

  const statisticsRefresher = createStatisticsLiveRefresher({ minIntervalMs: 3000, refresh: () => { void loadStatistics(rangeFilter); } });

  async function loadFirstPage(): Promise<void> {
    const gen = ++generation;
    loading = true;
    errorMessage = '';
    onConnectionChange('loading');
    try {
      const [page, providerRows] = await Promise.all([
        requestApi.requests(providerFilter && providerFilter !== 'all' ? { provider_id: providerFilter } : {}),
        providerApi.providers().catch(() => [] as Provider[]),
      ]);
      if (gen !== generation) return;
      providers = providerRows;
      void loadStatistics(rangeFilter);
      const liveRows = Array.from(liveState.requests.values());
      rows = mergeFinishedRequests(page.requests, null, liveState.pendingFinished, {}).requests;
      rows = [...liveRows, ...rows].slice(0, 50);
      nextCursor = page.next_cursor ?? null;
      cursorStack = [];
      onConnectionChange('loaded');
    } catch (error) {
      if (gen !== generation) return;
      errorMessage = error instanceof Error ? error.message : tr()('Could not load requests.');
      onConnectionChange('error');
    } finally {
      if (gen === generation) loading = false;
    }
  }

  async function loadPage(cursor: string | null, pushStack: boolean): Promise<void> {
    if (loadingMore) return;
    loadingMore = true;
    try {
      const page = await requestApi.requests({ ...(providerFilter && providerFilter !== 'all' ? { provider_id: providerFilter } : {}), ...(cursor ? { cursor } : {}) });
      const liveRows = Array.from(liveState.requests.values());
      rows = mergeFinishedRequests(page.requests, cursor, liveState.pendingFinished, {}).requests;
      rows = [...liveRows, ...rows].slice(0, 50);
      if (pushStack && cursor) cursorStack = [...cursorStack, cursor];
      nextCursor = page.next_cursor ?? null;
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : tr()('Could not load page'));
    } finally {
      loadingMore = false;
    }
  }

  function nextPage() { if (!nextCursor) return; void loadPage(nextCursor, true); }
  function prevPage() {
    if (!cursorStack.length) return;
    const stack = [...cursorStack]; stack.pop();
    const cursor = stack.length ? stack[stack.length - 1] : null;
    cursorStack = stack.slice(0, -1);
    void loadPage(cursor, false);
  }

  async function exportCsv() {
    try {
      const collected: RequestLog[] = [];
      let cursor: string | null | undefined = null;
      for (let i = 0; i < 20 && collected.length < 1000; i++) {
        const page = await requestApi.requests({ ...(providerFilter && providerFilter !== 'all' ? { provider_id: providerFilter } : {}), ...(cursor ? { cursor } : {}) });
        collected.push(...page.requests);
        cursor = page.next_cursor ?? null;
        if (!cursor) break;
      }
      const csv = requestsToCsv(collected.slice(0, 1000));
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = requestsCsvFilename(); a.click();
      URL.revokeObjectURL(url);
      showDashboardToast(tr()('Exported {count} requests', { count: Math.min(collected.length, 1000) }));
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : tr()('Export failed'));
    }
  }

  function syncRowsFromLive() {
    const liveRows = Array.from(liveState.requests.values());
    const finishedRows = Array.from(liveState.pendingFinished.values());
    const identities = new Set(rows.map(requestIdentity));
    rows = [...liveRows, ...finishedRows.filter((r) => !identities.has(requestIdentity(r))), ...rows.filter((r) => !isLiveRequest(r))].slice(0, 50);
    liveActive = liveState.activeCount;
  }

  function startLive() {
    stopLive();
    liveAbort = new AbortController();
    void overviewApi.streamRequestLive((event) => {
      if (event.type === 'finished') statisticsRefresher.schedule();
      const result = applyRequestLiveEvent(liveState, event, {});
      Object.assign(liveState, result.state);
      if (result.finished) liveState.pendingFinished.set(requestIdentity(result.finished), result.finished);
      syncRowsFromLive();
    }, liveAbort.signal);
    liveTimer = setInterval(() => { liveClock = Date.now(); }, 1000);
  }

  function stopLive() {
    liveAbort?.abort(); liveAbort = null;
    if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
  }

  function openDetail(row: Row) { detailRow = row; }
  function closeDetail() { detailRow = null; }

  $effect(() => {
    if (autoRefresh) startLive(); else stopLive();
    return () => stopLive();
  });

  $effect(() => {
    const unsub = pendingRequestSearch.subscribe((q) => { if (q) { search = q; pendingRequestSearch.set(null); } });
    unsubSearch = unsub;
    return unsub;
  });

  function dispose() {
    generation += 1; statsGeneration += 1;
    statsAbort?.abort(); statsAbort = null;
    statisticsRefresher.dispose(); stopLive(); unsubSearch?.();
  }

  return {
    get rows() { return rows; }, get providers() { return providers; }, get stats() { return stats; },
    get loading() { return loading; }, get loadingMore() { return loadingMore; }, get errorMessage() { return errorMessage; },
    get nextCursor() { return nextCursor; }, get cursorStack() { return cursorStack; }, set cursorStack(v: string[]) { cursorStack = v; },
    get liveClock() { return liveClock; }, get liveActive() { return liveActive; },
    get search() { return search; }, set search(v: string) { search = v; },
    get statusFilter() { return statusFilter; }, set statusFilter(v: StatusFilter) { statusFilter = v; },
    get providerFilter() { return providerFilter; }, set providerFilter(v: string) { providerFilter = v; }, get modelFilter() { return modelFilter; }, set modelFilter(v: string) { modelFilter = v; }, get keyFilter() { return keyFilter; }, set keyFilter(v: string) { keyFilter = v; }, get endpointFilter() { return endpointFilter; }, set endpointFilter(v: string) { endpointFilter = v; }, get modelOptions() { return modelOptions; }, get keyOptions() { return keyOptions; },
    get rangeFilter() { return rangeFilter; }, set rangeFilter(v: RangeFilter) { rangeFilter = v; },
    get autoRefresh() { return autoRefresh; }, set autoRefresh(v: boolean) { autoRefresh = v; },
    get columnLayout() { return columnLayout; },
    get detailRow() { return detailRow; }, get providerNameById() { return providerNameById; },
    get visibleRows() { return visibleRows; }, get metrics() { return metrics; },
    toggleVisibleColumn, moveColumn, resetColumns, clearFilters, loadStatistics, loadFirstPage, loadPage, nextPage, prevPage, exportCsv, openDetail, closeDetail, dispose,
  };
}

export type RequestsStore = ReturnType<typeof createRequestsStore>;
