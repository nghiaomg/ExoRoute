import { batch, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { currentSearch } from '../../lib/navigation/router';
import { matchesThresholds, requestThresholds, viewFromQuery, type RequestView } from './request.views';
import { takeRequestedStatus } from '../../lib/requests/request-intent';
import { comboApi, overviewApi, providerApi, requestApi, statisticsApi } from '../../lib/api';
import { pendingRequestSearch, showDashboardToast } from '../../lib/ui/dashboard-ui';
import type { GatewayCombo, Provider, RequestLiveRow, RequestLog, RequestLogFilters, RequestStatistics } from '../../lib/types';
import { parseUtcTimestamp, type Translate } from '../../lib/format';
import { isLiveRequest } from '../../lib/types';
import { FAILOVER_VISIBLE_MS, trackFailover, type FlowFailover } from './flow/request-flow.failover';
import { applyRequestLiveEvent, createRequestLiveState, requestIdentity } from './request.state';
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

export function createRequestsStore(getTr: () => Translate, onConnectionChange: (state: ConnectionState) => void) {
  const [rows, setRows] = createSignal<Row[]>([]);
  const [providers, setProviders] = createSignal<Provider[]>([]);
  const [stats, setStats] = createSignal<RequestStatistics | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [loadingMore, setLoadingMore] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal('');
  const [currentPage, setCurrentPage] = createSignal(1);
  const [pageCount, setPageCount] = createSignal(0);
  const [total, setTotal] = createSignal(0);
  const [partial, setPartial] = createSignal(false);
  const [persistedRows, setPersistedRows] = createSignal<RequestLog[]>([]);
  const [liveClock, setLiveClock] = createSignal(Date.now());
  const [liveActive, setLiveActive] = createSignal(0);
  const [liveRows, setLiveRows] = createSignal<RequestLiveRow[]>([]);
  const [search, setSearch] = createSignal('');
  const [statusFilter, setStatusFilter] = createSignal<StatusFilter>(takeRequestedStatus());
  const [providerFilter, setProviderFilter] = createSignal('');
  const [modelFilter, setModelFilter] = createSignal('');
  const [keyFilter, setKeyFilter] = createSignal('');
  const [endpointFilter, setEndpointFilter] = createSignal('all');
  const [rangeFilter, setRangeFilter] = createSignal<RangeFilter>('all');
  const [minDuration, setMinDuration] = createSignal('');
  const [minCost, setMinCost] = createSignal('');
  const [failoverOnly, setFailoverOnly] = createSignal(false);
  const [autoRefresh, setAutoRefresh] = createSignal(true);
  const [columnLayout, setColumnLayout] = createSignal(loadColumnLayout());
  const [detailRow, setDetailRow] = createSignal<Row | null>(null);
  const [pageRefresh, setPageRefresh] = createSignal(0);
  const [statsRefresh, setStatsRefresh] = createSignal(0);
  const [combos, setCombos] = createSignal<GatewayCombo[]>([]);
  const [failovers, setFailovers] = createSignal<FlowFailover[]>([]);
  const liveState = createRequestLiveState();
  let generation = 0;
  let statsGeneration = 0;
  let pageAbort: AbortController | null = null;
  let statsAbort: AbortController | null = null;
  let liveAbort: AbortController | null = null;
  let liveTimer: ReturnType<typeof setInterval> | null = null;
  let unsubSearch: (() => void) | null = null;

  const providerNameById = createMemo(() => new Map(providers().map((provider) => [provider.id, provider.name])));
  const rangeStart = createMemo(() => rangeFilter() === 'all' ? 0 : Date.now() - RANGE_MS[rangeFilter()]);
  const modelOptions = createMemo(() => [...new Set(rows().map((row) => row.model).filter(Boolean))].sort());
  const keyOptions = createMemo(() => [...new Map(rows().filter((row) => row.api_key_id).map((row) => [row.api_key_id!, { id: row.api_key_id!, name: row.api_key_name || row.api_key_id! }])).values()].sort((a, b) => a.name.localeCompare(b.name)));
  const visibleRows = createMemo(() => {
    const q = search().trim().toLowerCase();
    return rows().filter((row) => {
      const created = parseUtcTimestamp(row.created_at).getTime();
      if (Number.isFinite(created) && created < rangeStart()) return false;
      if (statusFilter() === 'live' && !isLiveRequest(row)) return false;
      if ((statusFilter() === '2xx' || statusFilter() === '4xx' || statusFilter() === '5xx') && isLiveRequest(row)) return false;
      if (statusFilter() === '2xx' && !(row.status != null && row.status >= 200 && row.status < 300)) return false;
      if (statusFilter() === '4xx' && !(row.status != null && row.status >= 400 && row.status < 500)) return false;
      if (statusFilter() === '5xx' && !(row.status != null && row.status >= 500)) return false;
      if (statusFilter() === 'success' && requestOutcome(row) !== 'success') return false;
      if (statusFilter() === 'failure' && requestOutcome(row) !== 'failure') return false;
      if (providerFilter() && row.provider_id !== providerFilter()) return false;
      if (modelFilter() && row.model !== modelFilter()) return false;
      if (keyFilter() && row.api_key_id !== keyFilter()) return false;
      if (endpointFilter() !== 'all' && row.client_protocol !== endpointFilter()) return false;
      if (!matchesThresholds(row, thresholds())) return false;
      if (!q) return true;
      const haystack = [row.model, row.route_alias, row.api_key_name, row.provider_id, providerNameById().get(row.provider_id ?? '')].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(q);
    });
  });
  const metrics = createMemo(() => requestPageMetrics(visibleRows(), liveClock()));

  function tr(): Translate { return getTr(); }

  function setLayout(layout: RequestColumnLayout): void {
    setColumnLayout(layout);
    saveColumnLayout(layout);
  }

  function toggleVisibleColumn(column: HideableRequestField): void {
    setLayout({ ...columnLayout(), hidden: { ...columnLayout().hidden, [column]: !columnLayout().hidden[column] } });
  }

  function moveColumn(column: RequestColumn, delta: -1 | 1): void {
    setLayout({ ...columnLayout(), order: moveRequestColumn(columnLayout().order, column, delta) });
  }

  function resetColumns(): void { setLayout(defaultColumnLayout()); }

  function clearFilters(): void {
    setSearch('');
    setStatusFilter('all');
    setProviderFilter('');
    setModelFilter('');
    setKeyFilter('');
    setEndpointFilter('all');
    setMinDuration('');
    setMinCost('');
    setFailoverOnly(false);
  }

  function thresholds() {
    return requestThresholds({ minDuration: minDuration(), minCost: minCost(), failover: failoverOnly() });
  }

  function currentView(): RequestView {
    return {
      search: search(), status: statusFilter(), provider: providerFilter(), model: modelFilter(), key: keyFilter(),
      endpoint: endpointFilter(), range: rangeFilter(), minDuration: minDuration(), minCost: minCost(), failover: failoverOnly(),
    };
  }

  function applyView(view: RequestView): void {
    batch(() => {
      setSearch(view.search);
      setStatusFilter(view.status);
      setProviderFilter(view.provider);
      setModelFilter(view.model);
      setKeyFilter(view.key);
      setEndpointFilter(view.endpoint);
      setRangeFilter(view.range);
      setMinDuration(view.minDuration);
      setMinCost(view.minCost);
      setFailoverOnly(view.failover);
    });
  }

  function requestFilters(): RequestLogFilters {
    return {
      provider_id: providerFilter() || undefined,
      api_key_id: keyFilter() || undefined,
      model: modelFilter() || undefined,
      client_protocol: endpointFilter() === 'all' ? undefined : endpointFilter(),
      status: statusFilter() === 'all' || statusFilter() === 'live' ? undefined : statusFilter(),
      q: search().trim() || undefined,
      ...thresholds(),
      created_after: rangeFilter() === 'all' ? undefined : new Date(Date.now() - RANGE_MS[rangeFilter()]).toISOString(),
    };
  }

  async function loadStatistics(range: RangeFilter = rangeFilter()): Promise<void> {
    const requestGeneration = ++statsGeneration;
    statsAbort?.abort();
    const controller = new AbortController();
    statsAbort = controller;
    try {
      const result = await statisticsApi.statistics(STATS_RANGE[range], controller.signal);
      if (requestGeneration === statsGeneration && range === rangeFilter()) setStats(result);
    } catch {
    } finally {
      if (statsAbort === controller) statsAbort = null;
    }
  }

  const statisticsRefresher = createStatisticsLiveRefresher({ minIntervalMs: 3000, refresh: () => { void loadStatistics(rangeFilter()); } });

  function syncLiveSummary(): void {
    setLiveActive(liveState.activeCount);
    setLiveRows(Array.from(liveState.requests.values()));
  }

  function syncRowsFromLive(): void {
    syncLiveSummary();
    if (currentPage() !== 1 && statusFilter() !== 'live') {
      setRows(persistedRows());
      return;
    }
    const committedIds = new Set(persistedRows().map(requestIdentity));
    const pending = [...liveState.pendingFinished.values()].filter((row) => !committedIds.has(requestIdentity(row)));
    setRows([...liveState.requests.values(), ...pending, ...persistedRows()]);
  }

  async function loadPage(page: number, filters: RequestLogFilters, replace: boolean): Promise<void> {
    const gen = ++generation;
    pageAbort?.abort();
    const controller = new AbortController();
    pageAbort = controller;
    setLoading(replace);
    setLoadingMore(!replace);
    setErrorMessage('');
    if (replace) onConnectionChange('loading');
    try {
      const result = await requestApi.requests({ ...filters, page }, controller.signal);
      if (gen !== generation) return;
      const lastPage = Math.max(1, result.page_count ?? page);
      if (page > lastPage) {
        await loadPage(lastPage, filters, replace);
        return;
      }
      setCurrentPage(result.page ?? page);
      setPageCount(result.page_count ?? (result.next_cursor ? page + 1 : page));
      setTotal(result.total ?? result.requests.length);
      setPartial(result.partial ?? false);
      setPersistedRows(result.requests);
      if (page === 1) for (const row of result.requests) liveState.pendingFinished.delete(requestIdentity(row));
      syncRowsFromLive();
      onConnectionChange('loaded');
    } catch (error) {
      if (gen !== generation || controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : tr()('Could not load requests.');
      if (replace) {
        setPersistedRows([]);
        setCurrentPage(1);
        syncRowsFromLive();
        setPageCount(0);
        setTotal(0);
        setErrorMessage(message);
        onConnectionChange('error');
      } else {
        showDashboardToast(message);
      }
    } finally {
      if (gen === generation) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }

  function goToPage(page: number): void {
    if (loading() || loadingMore() || !Number.isInteger(page) || page < 1 || page > pageCount() || page === currentPage()) return;
    void loadPage(page, requestFilters(), false);
  }

  async function exportCsv(): Promise<void> {
    try {
      const filters = requestFilters();
      const collected: RequestLog[] = [];
      let cursor: string | null | undefined = null;
      for (let index = 0; index < 20 && collected.length < 1000; index += 1) {
        const page = await requestApi.requests({ ...filters, cursor });
        collected.push(...page.requests);
        cursor = page.next_cursor ?? null;
        if (!cursor) break;
      }
      const csv = requestsToCsv(collected.slice(0, 1000));
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = requestsCsvFilename();
      link.click();
      URL.revokeObjectURL(url);
      showDashboardToast(tr()('Exported {count} requests', { count: Math.min(collected.length, 1000) }));
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : tr()('Export failed'));
    }
  }

  function startLive(): void {
    stopLive();
    liveAbort = new AbortController();
    void overviewApi.streamRequestLive((event) => {
      if (event.type === 'finished') statisticsRefresher.schedule();
      setFailovers((current) => trackFailover(current, liveState.requests, event, Date.now()));
      const result = applyRequestLiveEvent(liveState, event, {});
      Object.assign(liveState, result.state);
      if (result.finished) liveState.pendingFinished.set(requestIdentity(result.finished), result.finished);
      if (loading()) syncLiveSummary();
      else syncRowsFromLive();
    }, liveAbort.signal);
    liveTimer = setInterval(() => setLiveClock(Date.now()), 1000);
  }

  function stopLive(): void {
    liveAbort?.abort();
    liveAbort = null;
    if (liveTimer) clearInterval(liveTimer);
    liveTimer = null;
  }

  function openDetail(row: Row): void { setDetailRow(row); }
  function closeDetail(): void { setDetailRow(null); }

  createEffect(() => {
    pageRefresh();
    const filters = requestFilters();
    const timer = setTimeout(() => { void loadPage(1, filters, true); }, filters.q ? 220 : 0);
    onCleanup(() => {
      clearTimeout(timer);
      generation += 1;
      pageAbort?.abort();
    });
  });

  createEffect(() => {
    statsRefresh();
    void loadStatistics(rangeFilter());
  });

  createEffect(() => {
    if (autoRefresh()) startLive();
    else stopLive();
    onCleanup(stopLive);
  });

  function mount(): void {
    const linked = viewFromQuery(currentSearch());
    if (linked) applyView(linked);
    void providerApi.providers().then(setProviders).catch(() => {});
    void comboApi.combos().then(setCombos).catch(() => {});
    unsubSearch = pendingRequestSearch.subscribe((query) => {
      if (query) {
        setSearch(query);
        pendingRequestSearch.set(null);
      }
    });
  }

  function dispose(): void {
    generation += 1;
    statsGeneration += 1;
    pageAbort?.abort();
    pageAbort = null;
    statsAbort?.abort();
    statsAbort = null;
    statisticsRefresher.dispose();
    stopLive();
    unsubSearch?.();
    unsubSearch = null;
  }

  onCleanup(dispose);

  return {
    rows, providers, stats, loading, loadingMore, errorMessage, currentPage, pageCount, total, partial,
    liveClock, liveActive, liveRows, combos,
    recentFailovers: () => failovers().filter((failover) => liveClock() - failover.at < FAILOVER_VISIBLE_MS), search, setSearch, statusFilter, setStatusFilter, providerFilter, setProviderFilter,
    modelFilter, setModelFilter, keyFilter, setKeyFilter, endpointFilter, setEndpointFilter, rangeFilter, setRangeFilter,
    autoRefresh, setAutoRefresh, columnLayout, detailRow, providerNameById, modelOptions, keyOptions,
    visibleRows, metrics, pageRows: () => persistedRows().length, toggleVisibleColumn, moveColumn, resetColumns,
    clearFilters, minDuration, setMinDuration, minCost, setMinCost, failoverOnly, setFailoverOnly, currentView, applyView, mount, goToPage, exportCsv, openDetail, closeDetail, refreshPage: () => setPageRefresh((value) => value + 1),
    refreshStats: () => setStatsRefresh((value) => value + 1), dispose,
  };
}

export type RequestsStore = ReturnType<typeof createRequestsStore>;
