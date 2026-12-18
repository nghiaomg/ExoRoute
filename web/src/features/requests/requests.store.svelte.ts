import { overviewApi, providerApi, requestApi, statisticsApi } from '../../lib/api';
import { pendingRequestFilter, pendingRequestSearch, showDashboardToast } from '../../lib/dashboard-ui';
import type { Provider, RequestLiveRow, RequestLog, RequestStatistics } from '../../lib/types';
import type { Translate } from '../../lib/format';
import { isLiveRequest } from '../../lib/types';
import { applyRequestLiveEvent, createRequestLiveState, mergeFinishedRequests, requestIdentity } from './request.state';
import { requestOutcome, requestPageMetrics } from './request.metrics';
import { requestsCsvFilename, requestsToCsv } from './request.csv';
import { loadHiddenColumns, saveHiddenColumns, type HideableRequestColumn, type HiddenRequestColumns } from './request.visibility';
import { createStatisticsLiveRefresher } from './request.stats.refresh';

export type StatusFilter = 'all' | 'success' | 'failure' | '2xx' | '4xx' | '5xx' | 'live';
export type RangeFilter = '24h' | '7d' | '30d';
export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';

export const RANGE_MS: Record<RangeFilter, number> = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 };
export const STATS_RANGE: Record<RangeFilter, RequestStatistics['range']> = { '24h': '1d', '7d': '7d', '30d': '30d' };
export const RANGE_LABEL: Record<RangeFilter, string> = { '24h': '24 hours', '7d': '7 days', '30d': '30 days' };
export const RANGE_OPTIONS: readonly RangeFilter[] = ['24h', '7d', '30d'];

type Row = RequestLog | RequestLiveRow;

/** Rows per server page; mirrors the backend default page size. */
export const PAGE_SIZE = 50;
/** Cap for the live `pendingFinished` buffer; oldest entries evict first. */
export const MAX_PENDING_FINISHED = 50;

/**
 * Builds the server-side filter set for the current UI state. Every
 * visible filter goes to the server: `q` for the search box (matching
 * model/alias/key-name/provider), status classes, provider, and the
 * statistics range as an inclusive `created_after` bound. `live` has no
 * server equivalent, so it stays a client-side view filter.
 */
export function serverRequestFilters(input: {
  search: string;
  statusFilter: StatusFilter;
  providerFilter: string;
  rangeFilter: RangeFilter;
  cursor?: string | null;
  now?: number;
}): import('../../lib/types').RequestLogFilters {
  const now = input.now ?? Date.now();
  const filters: import('../../lib/types').RequestLogFilters = {};
  const q = input.search.trim();
  if (q) filters.q = q;
  if (input.providerFilter !== 'all') filters.provider_id = input.providerFilter;
  if (input.statusFilter !== 'all' && input.statusFilter !== 'live') filters.status = input.statusFilter;
  filters.created_after = new Date(now - RANGE_MS[input.rangeFilter]).toISOString();
  if (input.cursor) filters.cursor = input.cursor;
  return filters;
}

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
  let providerFilter = $state('all');
  let rangeFilter = $state<RangeFilter>('24h');
  let autoRefresh = $state(true);
  let hiddenColumns = $state<HiddenRequestColumns>(loadHiddenColumns());
  let detailOpen = $state(false);
  let detailRow = $state<Row | null>(null);
  const liveState = createRequestLiveState();
  let liveAbort: AbortController | null = null;
  let liveTimer: ReturnType<typeof setInterval> | null = null;
  let unsubSearch: (() => void) | null = null;
  let searchDebounce: ReturnType<typeof setTimeout> | null = null;
  let scanTruncated = $state(false);

  const providerNameById = $derived(new Map(providers.map((p) => [p.id, p.name])));
  const rangeStart = $derived(Date.now() - RANGE_MS[rangeFilter]);
  const tableColumnCount = $derived(6 + (hiddenColumns.provider ? 0 : 1) + (hiddenColumns.key ? 0 : 1));
  // Server-filtered rows arrive already matching search/status/provider/
  // range. The only remaining client filter is the `live` view (and the
  // range lower bound for live rows, whose created_at is empty).
  const visibleRows = $derived.by(() => {
    return rows.filter((row) => {
      if (statusFilter === 'live' && !isLiveRequest(row)) return false;
      if (statusFilter !== 'live') {
        const created = new Date(row.created_at).getTime();
        if (Number.isFinite(created) && created < rangeStart) return false;
      }
      return true;
    });
  });
  const metrics = $derived(requestPageMetrics(visibleRows, liveClock));

  function toggleVisibleColumn(column: HideableRequestColumn): void {
    hiddenColumns = { ...hiddenColumns, [column]: !hiddenColumns[column] };
    saveHiddenColumns(hiddenColumns);
  }

  function currentServerFilters(cursor?: string | null) {
    return serverRequestFilters({ search, statusFilter, providerFilter, rangeFilter, cursor });
  }

  /** Debounced search: typing schedules one server fetch, not one per keystroke. */
  function onSearchInput(): void {
    if (searchDebounce !== null) clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      searchDebounce = null;
      void loadFirstPage();
    }, 300);
  }

  function onStatusChange(): void {
    void loadFirstPage();
  }

  function onRangeChange(candidate: RangeFilter): void {
    if (rangeFilter === candidate) return;
    rangeFilter = candidate;
    void loadStatistics(candidate);
    void loadFirstPage();
  }

  /** Evicts oldest finished-live rows past the cap (FIFO by insertion order). */
  function prunePendingFinished(): void {
    while (liveState.pendingFinished.size > MAX_PENDING_FINISHED) {
      const oldest = liveState.pendingFinished.keys().next().value;
      if (oldest === undefined) break;
      liveState.pendingFinished.delete(oldest);
    }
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
      // Keep last good snapshot.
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
        requestApi.requests(currentServerFilters()),
        providerApi.providers().catch(() => [] as Provider[]),
      ]);
      if (gen !== generation) return;
      providers = providerRows;
      void loadStatistics(rangeFilter);
      scanTruncated = (page as { scan_truncated?: boolean }).scan_truncated ?? false;
      const merged = mergeFinishedRequests(page.requests, null, liveState.pendingFinished, currentServerFilters());
      liveState.pendingFinished = merged.pendingFinished;
      prunePendingFinished();
      const liveRows = Array.from(liveState.requests.values());
      rows = [...liveRows, ...merged.requests].slice(0, PAGE_SIZE);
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
    const gen = ++generation;
    loadingMore = true;
    try {
      const page = await requestApi.requests(currentServerFilters(cursor));
      if (gen !== generation) return;
      scanTruncated = (page as { scan_truncated?: boolean }).scan_truncated ?? false;
      const liveRows = Array.from(liveState.requests.values());
      const merged = mergeFinishedRequests(page.requests, cursor, liveState.pendingFinished, currentServerFilters());
      liveState.pendingFinished = merged.pendingFinished;
      prunePendingFinished();
      rows = [...liveRows, ...merged.requests].slice(0, PAGE_SIZE);
      if (pushStack && cursor) cursorStack = [...cursorStack, cursor];
      nextCursor = page.next_cursor ?? null;
    } catch (error) {
      if (gen !== generation) return;
      showDashboardToast(error instanceof Error ? error.message : tr()('Could not load page'));
    } finally {
      if (gen === generation) loadingMore = false;
    }
  }

  function nextPage() { if (!nextCursor) return; void loadPage(nextCursor, true); }
  function prevPage() {
    if (!cursorStack.length) return;
    // The stack holds the cursor used to reach each visited page, oldest
    // first. Going back pops the current entry and loads the new top (or
    // the first page when the stack empties).
    const stack = cursorStack.slice(0, -1);
    const cursor = stack.length ? stack[stack.length - 1] : null;
    cursorStack = stack;
    void loadPage(cursor, false);
  }

  async function exportCsv() {
    try {
      const collected: RequestLog[] = [];
      let cursor: string | null | undefined = null;
      for (let i = 0; i < 20 && collected.length < 1000; i++) {
        const page = await requestApi.requests({ ...currentServerFilters(cursor), limit: 200 });
        collected.push(...page.requests);
        cursor = page.next_cursor ?? null;
        if (!cursor) break;
      }
      // Export respects the on-screen column visibility: hidden columns
      // are excluded from the file entirely, mirroring the table.
      const hidden = new Set<string>();
      if (hiddenColumns.provider) hidden.add('provider_id');
      if (hiddenColumns.key) { hidden.add('api_key_id'); hidden.add('api_key_name'); }
      if (hiddenColumns.combo) hidden.add('route_alias');
      const csv = requestsToCsv(collected.slice(0, 1000), { hiddenColumns: hidden });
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
    rows = [...liveRows, ...finishedRows.filter((r) => !identities.has(requestIdentity(r))), ...rows.filter((r) => !isLiveRequest(r))].slice(0, PAGE_SIZE);
    liveActive = liveState.activeCount;
  }

  function startLive() {
    stopLive();
    liveAbort = new AbortController();
    void overviewApi.streamRequestLive((event) => {
      if (event.type === 'finished') statisticsRefresher.schedule();
      const result = applyRequestLiveEvent(liveState, event, currentServerFilters());
      Object.assign(liveState, result.state);
      // `applyRequestLiveEvent` already remembers the finished row under
      // the cap; pruning here is a belt-and-braces guard so no other
      // insertion path can grow the buffer without bound.
      prunePendingFinished();
      syncRowsFromLive();
    }, liveAbort.signal);
    liveTimer = setInterval(() => { liveClock = Date.now(); }, 1000);
  }

  function stopLive() {
    liveAbort?.abort(); liveAbort = null;
    if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
  }

  function openDetail(row: Row) { detailRow = row; detailOpen = true; }

  $effect(() => {
    if (autoRefresh) startLive(); else stopLive();
    return () => stopLive();
  });

  $effect(() => {
    const unsub = pendingRequestSearch.subscribe((q) => { if (q) { search = q; pendingRequestSearch.set(null); } });
    unsubSearch = unsub;
    return unsub;
  });

  $effect(() => {
    const unsub = pendingRequestFilter.subscribe((filter) => {
      if (!filter) return;
      pendingRequestFilter.set(null);
      if (filter.model) search = filter.model;
      if (filter.providerId) providerFilter = filter.providerId;
      if (filter.status) statusFilter = filter.status;
      void loadFirstPage();
    });
    return unsub;
  });

  function dispose() {
    generation += 1; statsGeneration += 1;
    statsAbort?.abort(); statsAbort = null;
    if (searchDebounce !== null) { clearTimeout(searchDebounce); searchDebounce = null; }
    statisticsRefresher.dispose(); stopLive(); unsubSearch?.();
  }

  return {
    get rows() { return rows; }, get providers() { return providers; }, get stats() { return stats; },
    get loading() { return loading; }, get loadingMore() { return loadingMore; }, get errorMessage() { return errorMessage; },
    get nextCursor() { return nextCursor; }, get cursorStack() { return cursorStack; }, set cursorStack(v: string[]) { cursorStack = v; },
    get liveClock() { return liveClock; }, get liveActive() { return liveActive; },
    get search() { return search; }, set search(v: string) { search = v; },
    get statusFilter() { return statusFilter; }, set statusFilter(v: StatusFilter) { statusFilter = v; },
    get providerFilter() { return providerFilter; }, set providerFilter(v: string) { providerFilter = v; },
    get rangeFilter() { return rangeFilter; }, set rangeFilter(v: RangeFilter) { rangeFilter = v; },
    get autoRefresh() { return autoRefresh; }, set autoRefresh(v: boolean) { autoRefresh = v; },
    get hiddenColumns() { return hiddenColumns; }, get detailOpen() { return detailOpen; }, set detailOpen(v: boolean) { detailOpen = v; },
    get detailRow() { return detailRow; }, get providerNameById() { return providerNameById; },
    get tableColumnCount() { return tableColumnCount; }, get visibleRows() { return visibleRows; }, get metrics() { return metrics; },
    get scanTruncated() { return scanTruncated; },
    toggleVisibleColumn, onSearchInput, onStatusChange, onRangeChange, loadStatistics, loadFirstPage, loadPage, nextPage, prevPage, exportCsv, openDetail, dispose,
  };
}

export type RequestsStore = ReturnType<typeof createRequestsStore>;
