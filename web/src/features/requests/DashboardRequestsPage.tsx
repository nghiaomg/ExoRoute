import SelectOptions from '../../components/ui/SelectOptions';
import { createMemo, createSignal, For, onMount, Show, type JSX } from 'solid-js';
import { buttonClass } from '../../components/ui/button-classes';
import { errorRateTone } from '../../lib/format/failure-rate';
import RequestViewsBar from './RequestViewsBar';
import RequestAnalysisPanel from './RequestAnalysisPanel';
import { rangeForAnalysis } from './request.analysis';
import RequestDetailDrawerSolid from '../../components/ui/RequestDetailDrawer';
import { formatCompactTokenTotal, formatCount, formatPercent, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { RequestLiveRow, RequestLog, SeriesPoint } from '../../lib/types';
import RequestFlowDiagram from './flow/RequestFlowDiagram';
import RequestColumnVisibilityMenu from './RequestColumnVisibilityMenu';
import RequestRecords from './RequestRecords';
import RequestsSparkline from './RequestsSparkline';
import { CacheMeter, LatencyBars, LiveModels, OutcomeMeter, StatNote } from './RequestStatDetails';
import { sparklineSeries, type SparklineSeries } from './request.sparkline';
import { createRequestsStore, RANGE_LABEL, RANGE_OPTIONS, type ConnectionState, type RangeFilter, type StatusFilter } from './requests.store';

export interface DashboardRequestsPageProps {
  tr: Translate;
  locale: Locale;
  onConnectionChange: (state: ConnectionState) => void;
}

type Row = RequestLog | RequestLiveRow;

const CONTROL = 'h-[34px] min-w-0 rounded-[8px] border border-rule bg-surface px-2.5 text-ink outline-none transition-[border-color] duration-[120ms] ease-[ease] placeholder:text-ink-3 focus:border-ink';
const PAGE_NUM = 'min-w-[30px] h-[30px] px-2 rounded-control border border-rule bg-surface text-[12px] font-normal leading-[normal] text-muted [font-family:var(--mono)] cursor-pointer not-aria-[current=page]:hover:border-rule-strong not-aria-[current=page]:hover:text-ink aria-[current=page]:border-ink aria-[current=page]:bg-ink aria-[current=page]:text-surface disabled:cursor-not-allowed disabled:opacity-[.45]';

interface RequestsStatsCardProps {
  value: () => string | number;
  title: string;
  accent: string;
  valueClass?: () => string;
  filterLabel?: string;
  onFilter?: () => void;
  sparkline?: () => SparklineSeries | undefined;
  sparklineFormat?: (value: number) => string;
  locale: Locale;
  unit?: () => string | undefined;
  fallback: JSX.Element;
}

const ERROR_TONE_TEXT = { ok: '', warn: 'text-warn', fail: 'text-fail' } as const;

function RequestsStatsCard(props: RequestsStatsCardProps) {
  return <div class="stats-card flex min-w-0 flex-col rounded-[10px] border border-rule bg-surface p-3" data-accent={props.accent}>
    <p class="stat-title m-0 text-[12px] leading-[1.5] text-muted">{props.title}</p>
    <div class="mt-1 flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
      <span class={`stat-value text-[24px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums ${props.valueClass?.() ?? ''}`}>{props.value()}<Show when={props.unit?.()}>{(unit) => <span class="ml-0.5 text-[12px] font-medium text-muted">{unit()}</span>}</Show></span>
      <Show when={props.onFilter && props.filterLabel}><button class="border-0 bg-transparent p-0 text-left text-[12px] font-medium text-action underline-offset-2 hover:underline" type="button" onClick={() => props.onFilter?.()}>{props.filterLabel}</button></Show>
    </div>
    <RequestsSparkline series={props.sparkline?.()} fallback={props.fallback} title={props.title} locale={props.locale} format={props.sparklineFormat ?? String} />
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

  const hasRequests = (point: SeriesPoint) => point.requests > 0;
  const seriesOf = (value: (point: SeriesPoint) => number, keep?: (point: SeriesPoint) => boolean) => () => store.stats() ? sparklineSeries(store.stats()!.series.points, value, keep) : undefined;

  return <div class="contents">
    <header class="flex min-w-0 max-w-full flex-wrap items-end justify-between gap-3">
      <div><h1 class="m-0 text-[26px] font-semibold tracking-[-0.02em] text-ink">{props.tr('Requests')}</h1><p class="mb-0 mt-1 max-w-[72ch] text-sm text-muted">{props.tr('Inspect gateway traffic and debug failures.')}</p></div>
      <div class="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <button class={buttonClass('default', 'default', 'gap-2')} type="button" aria-pressed={store.autoRefresh()} onClick={() => store.setAutoRefresh(!store.autoRefresh())}><span class={`inline-block size-[7px] flex-none rounded-full ${store.autoRefresh() ? 'bg-ok [box-shadow:0_0_0_3px_color-mix(in_srgb,var(--ok)_18%,transparent)]' : 'bg-ink-3'}`} aria-hidden="true" />{props.tr('Live')}</button>
        <button class={buttonClass()} type="button" onClick={() => void store.exportCsv()}>{props.tr('Export CSV')}</button>
      </div>
    </header>

    <RequestFlowDiagram tr={props.tr} locale={props.locale} rangeLabel={props.tr(RANGE_LABEL[store.rangeFilter() === 'all' ? '30d' : store.rangeFilter()])} stats={store.stats()} providers={store.providers()} liveRows={store.liveRows()} combos={store.combos()} failovers={store.recentFailovers()} activeCount={store.liveActive()} selectedProviderId={store.providerFilter()} onSelectProvider={store.setProviderFilter} />

    <div class="grid min-w-0 grid-cols-1 gap-3 min-[721px]:grid-cols-2 min-[1081px]:grid-cols-4">
      <RequestsStatsCard value={() => store.stats() ? formatCount(store.stats()!.total_requests, props.locale) : '—'} title={props.tr('Requests')} accent="blue" locale={props.locale} sparkline={seriesOf((point) => point.requests)} sparklineFormat={(value) => formatCount(value, props.locale)} fallback={<StatNote text={props.tr('Not enough data for a trend yet')} />} />
      <RequestsStatsCard value={() => store.stats() ? `${Math.round(store.stats()!.success_rate * 10) / 10}%` : '—'} title={props.tr('Success Rate')} accent="green" valueClass={() => (store.stats() ? ERROR_TONE_TEXT[errorRateTone(100 - store.stats()!.success_rate, 100)] : '')} locale={props.locale} sparkline={seriesOf((point) => (point.successes / point.requests) * 100, hasRequests)} sparklineFormat={(value) => formatPercent(value, props.locale)} fallback={<Show when={store.stats()} fallback={<StatNote text={props.tr('Loading…')} />}>{(stats) => <OutcomeMeter stats={stats()} tr={props.tr} locale={props.locale} />}</Show>} />
      <RequestsStatsCard value={() => store.stats()?.average_latency_ms ? Math.round(store.stats()!.average_latency_ms) : '—'} title={props.tr('Avg Latency')} accent="purple" locale={props.locale} sparkline={seriesOf((point) => point.average_latency_ms, hasRequests)} sparklineFormat={(value) => `${formatCount(value, props.locale)} ms`} unit={() => store.stats()?.average_latency_ms ? 'ms' : undefined} fallback={<Show when={store.stats()} fallback={<StatNote text={props.tr('Loading…')} />}>{(stats) => <LatencyBars stats={stats()} tr={props.tr} locale={props.locale} />}</Show>} />
      <RequestsStatsCard value={() => store.stats() ? formatCount(store.stats()!.failures, props.locale) : '—'} title={props.tr('Failed')} accent="red" valueClass={() => (store.stats() && store.stats()!.failures > 0 ? 'text-fail' : '')} locale={props.locale} sparkline={seriesOf((point) => point.failures)} sparklineFormat={(value) => formatCount(value, props.locale)} filterLabel={props.tr('View failed requests')} onFilter={() => store.setStatusFilter('failure')} fallback={<StatNote text={props.tr('Not enough data for a trend yet')} />} />
      <RequestsStatsCard value={() => formatCount(store.liveActive(), props.locale)} title={props.tr('Active now')} accent="blue" locale={props.locale} fallback={<LiveModels rows={store.liveRows()} tr={props.tr} />} />
      <RequestsStatsCard value={() => store.stats() ? formatCompactTokenTotal(store.stats()!.input_tokens, props.locale) : '—'} title={props.tr('Input tokens')} accent="blue" locale={props.locale} sparkline={seriesOf((point) => point.input_tokens)} sparklineFormat={(value) => formatCompactTokenTotal(value, props.locale)} fallback={<StatNote text={props.tr('Not enough data for a trend yet')} />} />
      <RequestsStatsCard value={() => store.stats() ? formatCompactTokenTotal(store.stats()!.output_tokens, props.locale) : '—'} title={props.tr('Output tokens')} accent="green" locale={props.locale} sparkline={seriesOf((point) => point.output_tokens)} sparklineFormat={(value) => formatCompactTokenTotal(value, props.locale)} fallback={<StatNote text={props.tr('Not enough data for a trend yet')} />} />
      <RequestsStatsCard value={() => store.stats() ? formatCompactTokenTotal(store.stats()!.cached_tokens, props.locale) : '—'} title={props.tr('Cached tokens')} accent="violet" locale={props.locale} fallback={<Show when={store.stats()} fallback={<StatNote text={props.tr('Loading…')} />}>{(stats) => <CacheMeter stats={stats()} tr={props.tr} locale={props.locale} />}</Show>} />
    </div>

    <RequestAnalysisPanel range={rangeForAnalysis(store.rangeFilter())} tr={props.tr} locale={props.locale} />

    <section class="requests-log-panel min-w-0 max-w-full">
      <div class="mb-4 flex min-w-0 max-w-full flex-wrap items-center justify-between gap-3">
        <div><h2 class="m-0 text-base font-semibold">{props.tr('Requests')}</h2><p class="mb-0 mt-1 text-xs text-muted">{props.tr('Showing {count} of {total} requests', { count: store.statusFilter() === 'live' ? store.visibleRows().length : store.pageRows(), total: store.loading() ? '—' : formatCount(store.total(), props.locale) })}</p></div>
        <div class="req-toolbar flex flex-wrap items-center gap-2">
          <RequestColumnVisibilityMenu tr={props.tr} layout={store.columnLayout()} onToggle={store.toggleVisibleColumn} onMove={store.moveColumn} onReset={store.resetColumns} />
          <button class={buttonClass('ghost', 'sm')} type="button" hidden={!store.search() && store.statusFilter() === 'all' && !store.providerFilter() && !store.modelFilter() && !store.keyFilter() && store.endpointFilter() === 'all' && !store.minDuration() && !store.minCost() && !store.failoverOnly()} onClick={store.clearFilters}>{props.tr('Clear filters')}</button>
        </div>
      </div>
      <div class="mb-3 grid min-w-0 grid-cols-1 gap-2.5 min-[481px]:grid-cols-2 min-[721px]:grid-cols-3 min-[1181px]:grid-cols-6">
        <label class="col-span-full grid min-w-0 gap-1.5"><span class="sr-only">{props.tr('Search requests')}</span><input class={`${CONTROL} w-full`} type="search" maxLength={256} value={store.search()} aria-label={props.tr('Search requests')} placeholder={props.tr('Search model, key, provider…')} onInput={(event) => store.setSearch(event.currentTarget.value)} /></label>
        <label class="grid min-w-0 gap-1.5"><span class="sr-only">{props.tr('Time range')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Time range') }} value={store.rangeFilter()} items={RANGE_OPTIONS.map((option) => ({ value: option, label: props.tr(RANGE_LABEL[option]) }))} onValueChange={(next) => store.setRangeFilter(next as RangeFilter)} /></label>
        <label class="grid min-w-0 gap-1.5"><span class="sr-only">{props.tr('Provider')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Filter by provider') }} value={store.providerFilter()} items={[{ value: '', label: props.tr('All providers') }, ...store.providers().map((provider) => ({ value: provider.id, label: provider.name }))]} onValueChange={(next) => store.setProviderFilter(next)} /></label>
        <label class="grid min-w-0 gap-1.5"><span class="sr-only">{props.tr('Model')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Filter by model') }} value={store.modelFilter()} items={[{ value: '', label: props.tr('All models') }, ...store.modelOptions().map((model) => ({ value: model, label: `${props.tr('Model')}: ${model}` }))]} onValueChange={(next) => store.setModelFilter(next)} /></label>
        <label class="grid min-w-0 gap-1.5"><span class="sr-only">{props.tr('Status')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Filter by status') }} value={store.statusFilter()} items={[{ value: 'all', label: props.tr('All statuses') }, { value: 'success', label: props.tr('Success') }, { value: 'failure', label: props.tr('Failure') }, { value: 'live', label: props.tr('Live only') }]} onValueChange={(next) => store.setStatusFilter(next as StatusFilter)} /></label>
        <label class="grid min-w-0 gap-1.5"><span class="sr-only">{props.tr('API keys')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('API keys') }} value={store.keyFilter()} items={[{ value: '', label: props.tr('API keys') }, ...store.keyOptions().map((key) => ({ value: key.id, label: `${props.tr('API keys')}: ${key.name}` }))]} onValueChange={(next) => store.setKeyFilter(next)} /></label>
        <label class="grid min-w-0 gap-1.5"><span class="sr-only">{props.tr('Endpoint')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Endpoint') }} value={store.endpointFilter()} items={[{ value: 'all', label: props.tr('All') }, ...protocols().map((protocol) => ({ value: String(protocol), label: `/${String(protocol).replaceAll('_', '/')}` }))]} onValueChange={(next) => store.setEndpointFilter(next)} /></label>
      </div>
      <RequestViewsBar store={store} tr={props.tr} />
      <div class="active-filters mb-3 flex flex-wrap items-center gap-1.5">
        <Show when={store.search()}><span class="filter-chip-base">{props.tr('Search requests')}: {store.search()}<button class="ml-1 size-[18px] cursor-pointer rounded-full border-0 bg-transparent p-0 text-[13px] leading-none text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('search')}>×</button></span></Show>
        <Show when={store.statusFilter() !== 'all'}><span class="filter-chip-base">{props.tr('Status')}: {store.statusFilter()}<button class="ml-1 size-[18px] cursor-pointer rounded-full border-0 bg-transparent p-0 text-[13px] leading-none text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('status')}>×</button></span></Show>
        <Show when={store.providerFilter()}><span class="filter-chip-base">{props.tr('Provider')}: {store.providerNameById().get(store.providerFilter()) ?? store.providerFilter()}<button class="ml-1 size-[18px] cursor-pointer rounded-full border-0 bg-transparent p-0 text-[13px] leading-none text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('provider')}>×</button></span></Show>
        <Show when={store.modelFilter()}><span class="filter-chip-base">{props.tr('Model')}: {store.modelFilter()}<button class="ml-1 size-[18px] cursor-pointer rounded-full border-0 bg-transparent p-0 text-[13px] leading-none text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('model')}>×</button></span></Show>
        <Show when={store.keyFilter()}><span class="filter-chip-base">{props.tr('API keys')}: {store.keyOptions().find((key) => key.id === store.keyFilter())?.name ?? store.keyFilter()}<button class="ml-1 size-[18px] cursor-pointer rounded-full border-0 bg-transparent p-0 text-[13px] leading-none text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('key')}>×</button></span></Show>
        <Show when={store.endpointFilter() !== 'all'}><span class="filter-chip-base">{props.tr('Endpoint')}: {store.endpointFilter()}<button class="ml-1 size-[18px] cursor-pointer rounded-full border-0 bg-transparent p-0 text-[13px] leading-none text-muted" type="button" aria-label={props.tr('Dismiss')} onClick={() => clearFilter('endpoint')}>×</button></span></Show>
      </div>
      <RequestRecords tr={props.tr} locale={props.locale} rows={store.visibleRows()} providers={store.providers()} layout={store.columnLayout()} liveClock={store.liveClock()} onOpen={store.openDetail} />
      <Show when={store.errorMessage()}><p class="rounded-[8px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg px-[11px] py-[9px] text-sm text-fail" role="alert">{store.errorMessage()}</p></Show>
      <Show when={store.partial()}><p class="text-xs text-muted" role="status">{props.tr('Partial data')}</p></Show>
      <Show when={store.statusFilter() !== 'live' && store.pageCount() > 1}>
        <nav class="mt-4 grid items-center justify-between gap-3 pt-3.5" aria-label={props.tr('Requests')}>
          <div class="flex flex-wrap items-center gap-1.5">
            <button class={PAGE_NUM} type="button" onClick={() => store.goToPage(store.currentPage() - 1)} disabled={store.currentPage() <= 1 || store.loading() || store.loadingMore()}>← {props.tr('Prev')}</button>
            <For each={pageNumbers()}>{(page, index) => <>
              <Show when={index() > 0 && page - pageNumbers()[index() - 1] > 1}><span aria-hidden="true">…</span></Show>
              <button class={PAGE_NUM} type="button" aria-label={props.tr('Page {current}', { current: page })} aria-current={page === store.currentPage() ? 'page' : undefined} disabled={store.loading() || store.loadingMore()} onClick={() => store.goToPage(page)}>{formatCount(page, props.locale)}</button>
            </>}</For>
            <button class={PAGE_NUM} type="button" onClick={() => store.goToPage(store.currentPage() + 1)} disabled={store.currentPage() >= store.pageCount() || store.loading() || store.loadingMore()}>{props.tr('Next')} →</button>
          </div>
          <form class="request-page-jump flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); store.goToPage(Number(pageInput())); setPageInput(''); }}>
            <input class={`${CONTROL} w-20`} type="number" min="1" max={store.pageCount()} required placeholder={String(store.currentPage())} aria-label={props.tr('Page {current}', { current: store.currentPage() })} value={pageInput()} onInput={(event) => setPageInput(event.currentTarget.value)} />
            <button class={buttonClass('default', 'sm')} type="submit" disabled={store.loading() || store.loadingMore()}>{props.tr('Apply')}</button>
          </form>
        </nav>
      </Show>
      <span class="mt-3 block text-xs text-muted tabular-nums" aria-live="polite">{store.loading() || store.loadingMore() ? props.tr('Loading…') : props.tr('{count} rows', { count: store.visibleRows().length })}</span>
    </section>

    <RequestDetailDrawerSolid providerNames={store.providerNameById()} row={store.detailRow()} providerName={store.detailRow() ? providerLabel(store.detailRow()!) : undefined} tr={props.tr} locale={props.locale} onClose={store.closeDetail} />
  </div>;
}
