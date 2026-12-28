import { createMemo, createSignal, For, onMount, Show } from 'solid-js';
import RequestDetailDrawerSolid from '../../components/ui/RequestDetailDrawer';
import { formatCompactTokenTotal, formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { RequestLiveRow, RequestLog } from '../../lib/types';
import RequestColumnVisibilityMenu from './RequestColumnVisibilityMenu';
import RequestRecords from './RequestRecords';
import { createRequestsStore, RANGE_LABEL, RANGE_OPTIONS, type ConnectionState, type RangeFilter, type StatusFilter } from './requests.store';

export interface DashboardRequestsPageProps {
  tr: Translate;
  locale: Locale;
  onConnectionChange: (state: ConnectionState) => void;
}

type Row = RequestLog | RequestLiveRow;

interface RequestsStatsCardProps {
  eyebrow: string;
  value: () => string | number;
  title: string;
  accent: string;
  sparkline?: () => number[] | undefined;
  unit?: () => string | undefined;
}

function RequestsStatsCard(props: RequestsStatsCardProps) {
  const width = () => {
    const points = props.sparkline?.();
    return points && points.length > 1 ? Math.round(100 * points[points.length - 1] / Math.max(1, ...points)) : 0;
  };
  return <div class="card stats-card min-w-0" data-accent={props.accent}>
    <div class="card-head"><span class="small muted">{props.eyebrow}</span></div>
    <span class="stats-value">{props.value()}<Show when={props.unit?.()}>{(unit) => <span class="small muted">{unit()}</span>}</Show></span>
    <p class="stat-title card-sub">{props.title}</p>
    <Show when={(props.sparkline?.()?.length ?? 0) > 1}><div class="track"><i style={{ width: `${width()}%` }} aria-label={props.title} /></div></Show>
  </div>;
}

export default function DashboardRequestsPage(props: DashboardRequestsPageProps) {
  const store = createRequestsStore(() => props.tr, props.onConnectionChange);
  const [pageInput, setPageInput] = createSignal('');
  const pageNumbers = createMemo(() => [...new Set([1, store.currentPage() - 1, store.currentPage(), store.currentPage() + 1, store.pageCount()])]
    .filter((page) => page >= 1 && page <= store.pageCount()).sort((a, b) => a - b));
  const protocols = createMemo(() => [...new Set(store.rows().map((row) => row.client_protocol).filter(Boolean))]);
  const providerLabel = (row: Row) => (row.provider_id && store.providerNameById().get(row.provider_id)) || row.provider_id || '—';

  onMount(store.mount);

  function clearFilter(key: 'search' | 'status' | 'provider' | 'model' | 'key' | 'endpoint'): void {
    if (key === 'search') store.setSearch('');
    if (key === 'status') store.setStatusFilter('all');
    if (key === 'provider') store.setProviderFilter('');
    if (key === 'model') store.setModelFilter('');
    if (key === 'key') store.setKeyFilter('');
    if (key === 'endpoint') store.setEndpointFilter('all');
  }

  return <div class="contents">
    <header class="page-head flex flex-wrap items-end justify-between gap-3">
      <div><h1 class="m-0 text-2xl font-semibold text-ink">{props.tr('Requests')}</h1><p class="lede mb-0 mt-1 text-sm text-muted">{props.tr('Inspect gateway traffic and debug failures.')}</p></div>
      <div class="actions flex flex-wrap items-center gap-2">
        <button class={`btn inline-flex items-center gap-2 ${store.autoRefresh() ? 'live-on' : ''}`} type="button" aria-pressed={store.autoRefresh()} onClick={() => store.setAutoRefresh(!store.autoRefresh())}><span class="live-dot" aria-hidden="true" />{props.tr('Live')}</button>
        <button class="btn" type="button" onClick={() => void store.exportCsv()}>{props.tr('Export CSV')}</button>
      </div>
    </header>

    <div class="grid min-w-0 grid-cols-1 gap-[16px] min-[721px]:grid-cols-2 min-[1081px]:grid-cols-4">
      <RequestsStatsCard eyebrow={props.tr('Traffic')} value={() => store.stats() ? formatCount(store.stats()!.total_requests, props.locale) : '—'} title={props.tr('Requests')} accent="blue" sparkline={() => store.stats()?.series.points.map((point) => point.requests)} />
      <RequestsStatsCard eyebrow={props.tr('Reliability')} value={() => store.stats() ? `${Math.round(store.stats()!.success_rate * 10) / 10}%` : '—'} title={props.tr('Success Rate')} accent="green" sparkline={() => store.stats()?.series.points.map((point) => point.successes)} />
      <RequestsStatsCard eyebrow={props.tr('Performance')} value={() => store.stats()?.average_latency_ms ? Math.round(store.stats()!.average_latency_ms) : '—'} title={props.tr('Avg Latency')} accent="purple" sparkline={() => store.stats()?.series.points.map((point) => Math.round(point.average_latency_ms))} unit={() => store.stats()?.average_latency_ms ? 'ms' : undefined} />
      <RequestsStatsCard eyebrow={props.tr('Failures')} value={() => store.stats() ? formatCount(store.stats()!.failures, props.locale) : '—'} title={props.tr('Failed')} accent="red" sparkline={() => store.stats()?.series.points.map((point) => point.failures)} />
      <RequestsStatsCard eyebrow={props.tr('Traffic')} value={() => formatCount(store.liveActive(), props.locale)} title={props.tr('Active now')} accent="blue" />
      <RequestsStatsCard eyebrow={props.tr('Tokens')} value={() => store.stats() ? formatCompactTokenTotal(store.stats()!.input_tokens, props.locale) : '—'} title={props.tr('Input tokens')} accent="blue" sparkline={() => store.stats()?.series.points.map((point) => point.input_tokens)} />
      <RequestsStatsCard eyebrow={props.tr('Tokens')} value={() => store.stats() ? formatCompactTokenTotal(store.stats()!.output_tokens, props.locale) : '—'} title={props.tr('Output tokens')} accent="green" sparkline={() => store.stats()?.series.points.map((point) => point.output_tokens)} />
      <RequestsStatsCard eyebrow={props.tr('Efficiency')} value={() => store.stats() ? formatCompactTokenTotal(store.stats()!.cached_tokens, props.locale) : '—'} title={props.tr('Cached tokens')} accent="violet" />
    </div>

    <section class="panel requests-log-panel">
      <div class="sec-head mb-4 flex flex-wrap items-center justify-between gap-3">
        <div><h2 class="m-0 text-base font-semibold">{props.tr('Requests')}</h2><p class="mb-0 mt-1 text-xs text-muted">{props.tr('Showing {count} of {total} requests', { count: store.statusFilter() === 'live' ? store.visibleRows().length : store.pageRows(), total: store.loading() ? '—' : formatCount(store.total(), props.locale) })}</p></div>
        <div class="req-toolbar flex flex-wrap items-center gap-2">
          <RequestColumnVisibilityMenu tr={props.tr} layout={store.columnLayout()} onToggle={store.toggleVisibleColumn} onMove={store.moveColumn} onReset={store.resetColumns} />
          <button class="btn btn--sm btn--ghost" type="button" hidden={!store.search() && store.statusFilter() === 'all' && !store.providerFilter() && !store.modelFilter() && !store.keyFilter() && store.endpointFilter() === 'all'} onClick={store.clearFilters}>{props.tr('Clear filters')}</button>
        </div>
      </div>
      <div class="mb-[12px] grid min-w-0 grid-cols-1 gap-[10px] min-[481px]:grid-cols-2 min-[721px]:grid-cols-3 min-[1181px]:grid-cols-6">
        <label class="field col-span-full min-w-0"><span class="sr-only">{props.tr('Search requests')}</span><input class="input w-full" type="search" maxLength={256} value={store.search()} aria-label={props.tr('Search requests')} placeholder={props.tr('Search model, key, provider…')} onInput={(event) => store.setSearch(event.currentTarget.value)} /></label>
        <label class="field min-w-0"><span class="sr-only">{props.tr('Time range')}</span><select class="select w-full" aria-label={props.tr('Time range')} value={store.rangeFilter()} onChange={(event) => store.setRangeFilter(event.currentTarget.value as RangeFilter)}><For each={RANGE_OPTIONS}>{(option) => <option value={option}>{props.tr(RANGE_LABEL[option])}</option>}</For></select></label>
        <label class="field min-w-0"><span class="sr-only">{props.tr('Provider')}</span><select class="select w-full" value={store.providerFilter()} aria-label={props.tr('Filter by provider')} onChange={(event) => store.setProviderFilter(event.currentTarget.value)}><option value="">{props.tr('All providers')}</option><For each={store.providers()}>{(provider) => <option value={provider.id}>{provider.name}</option>}</For></select></label>
        <label class="field min-w-0"><span class="sr-only">{props.tr('Model')}</span><select class="select w-full" value={store.modelFilter()} aria-label={props.tr('Filter by model')} onChange={(event) => store.setModelFilter(event.currentTarget.value)}><option value="">{props.tr('All models')}</option><For each={store.modelOptions()}>{(model) => <option value={model}>{props.tr('Model')}: {model}</option>}</For></select></label>
        <label class="field min-w-0"><span class="sr-only">{props.tr('Status')}</span><select class="select w-full" value={store.statusFilter()} aria-label={props.tr('Filter by status')} onChange={(event) => store.setStatusFilter(event.currentTarget.value as StatusFilter)}><option value="all">{props.tr('All statuses')}</option><option value="success">{props.tr('Success')}</option><option value="failure">{props.tr('Failure')}</option><option value="live">{props.tr('Live only')}</option></select></label>
        <label class="field min-w-0"><span class="sr-only">{props.tr('API keys')}</span><select class="select w-full" value={store.keyFilter()} aria-label={props.tr('API keys')} onChange={(event) => store.setKeyFilter(event.currentTarget.value)}><option value="">{props.tr('API keys')}</option><For each={store.keyOptions()}>{(key) => <option value={key.id}>{props.tr('API keys')}: {key.name}</option>}</For></select></label>
        <label class="field min-w-0"><span class="sr-only">{props.tr('Endpoint')}</span><select class="select w-full" value={store.endpointFilter()} aria-label={props.tr('Endpoint')} onChange={(event) => store.setEndpointFilter(event.currentTarget.value)}><option value="all">{props.tr('All')}</option><For each={protocols()}>{(protocol) => <option value={protocol}>/{String(protocol).replaceAll('_', '/')}</option>}</For></select></label>
      </div>
      <div class="active-filters mb-3 flex flex-wrap gap-1.5">
        <Show when={store.search()}><span class="filter-chip inline-flex items-center gap-1 rounded-full border border-[var(--rule)] bg-surface-sunken px-2 py-1 text-xs">{props.tr('Search requests')}: {store.search()}<button class="ml-1 cursor-pointer border-0 bg-transparent p-0 text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('search')}>×</button></span></Show>
        <Show when={store.statusFilter() !== 'all'}><span class="filter-chip inline-flex items-center gap-1 rounded-full border border-[var(--rule)] bg-surface-sunken px-2 py-1 text-xs">{props.tr('Status')}: {store.statusFilter()}<button class="ml-1 cursor-pointer border-0 bg-transparent p-0 text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('status')}>×</button></span></Show>
        <Show when={store.providerFilter()}><span class="filter-chip inline-flex items-center gap-1 rounded-full border border-[var(--rule)] bg-surface-sunken px-2 py-1 text-xs">{props.tr('Provider')}: {store.providerNameById().get(store.providerFilter()) ?? store.providerFilter()}<button class="ml-1 cursor-pointer border-0 bg-transparent p-0 text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('provider')}>×</button></span></Show>
        <Show when={store.modelFilter()}><span class="filter-chip inline-flex items-center gap-1 rounded-full border border-[var(--rule)] bg-surface-sunken px-2 py-1 text-xs">{props.tr('Model')}: {store.modelFilter()}<button class="ml-1 cursor-pointer border-0 bg-transparent p-0 text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('model')}>×</button></span></Show>
        <Show when={store.keyFilter()}><span class="filter-chip inline-flex items-center gap-1 rounded-full border border-[var(--rule)] bg-surface-sunken px-2 py-1 text-xs">{props.tr('API keys')}: {store.keyOptions().find((key) => key.id === store.keyFilter())?.name ?? store.keyFilter()}<button class="ml-1 cursor-pointer border-0 bg-transparent p-0 text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('key')}>×</button></span></Show>
        <Show when={store.endpointFilter() !== 'all'}><span class="filter-chip inline-flex items-center gap-1 rounded-full border border-[var(--rule)] bg-surface-sunken px-2 py-1 text-xs">{props.tr('Endpoint')}: {store.endpointFilter()}<button class="ml-1 cursor-pointer border-0 bg-transparent p-0 text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('endpoint')}>×</button></span></Show>
      </div>
      <RequestRecords tr={props.tr} locale={props.locale} rows={store.visibleRows()} providers={store.providers()} layout={store.columnLayout()} liveClock={store.liveClock()} onOpen={store.openDetail} />
      <Show when={store.errorMessage()}><p class="form-error text-sm text-fail" role="alert">{store.errorMessage()}</p></Show>
      <Show when={store.partial()}><p class="small muted text-xs text-muted" role="status">{props.tr('Partial data')}</p></Show>
      <Show when={store.statusFilter() !== 'live' && store.pageCount() > 1}>
        <nav class="pagination mt-4 grid gap-3" aria-label={props.tr('Requests')}>
          <div class="page-controls flex flex-wrap items-center gap-1.5">
            <button class="page-num" type="button" onClick={() => store.goToPage(store.currentPage() - 1)} disabled={store.currentPage() <= 1 || store.loading() || store.loadingMore()}>← {props.tr('Prev')}</button>
            <For each={pageNumbers()}>{(page, index) => <>
              <Show when={index() > 0 && page - pageNumbers()[index() - 1] > 1}><span aria-hidden="true">…</span></Show>
              <button class="page-num" type="button" aria-label={props.tr('Page {current}', { current: page })} aria-current={page === store.currentPage() ? 'page' : undefined} disabled={store.loading() || store.loadingMore()} onClick={() => store.goToPage(page)}>{formatCount(page, props.locale)}</button>
            </>}</For>
            <button class="page-num" type="button" onClick={() => store.goToPage(store.currentPage() + 1)} disabled={store.currentPage() >= store.pageCount() || store.loading() || store.loadingMore()}>{props.tr('Next')} →</button>
          </div>
          <form class="page-controls request-page-jump flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); store.goToPage(Number(pageInput())); setPageInput(''); }}>
            <input class="input w-20 min-w-0" type="number" min="1" max={store.pageCount()} required placeholder={String(store.currentPage())} aria-label={props.tr('Page {current}', { current: store.currentPage() })} value={pageInput()} onInput={(event) => setPageInput(event.currentTarget.value)} />
            <button class="btn btn--sm" type="submit" disabled={store.loading() || store.loadingMore()}>{props.tr('Apply')}</button>
          </form>
        </nav>
      </Show>
      <span class="stamp mt-3 block text-xs text-muted" aria-live="polite">{store.loading() || store.loadingMore() ? props.tr('Loading…') : props.tr('{count} rows', { count: store.visibleRows().length })}</span>
    </section>

    <RequestDetailDrawerSolid row={store.detailRow()} providerName={store.detailRow() ? providerLabel(store.detailRow()!) : undefined} tr={props.tr} locale={props.locale} onClose={store.closeDetail} />
  </div>;
}
