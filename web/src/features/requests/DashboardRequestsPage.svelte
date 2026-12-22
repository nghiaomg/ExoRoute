<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCompactTokenTotal } from '../../lib/format';
  import StatsCard from '../../components/ui/StatsCard.svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import type { RequestLiveRow, RequestLog } from '../../lib/types';
  import RequestRecords from './RequestRecords.svelte';
  import RequestColumnVisibilityMenu from './RequestColumnVisibilityMenu.svelte';
  import RequestDetailDrawer from '../../components/ui/RequestDetailDrawer.svelte';
  import { createRequestsStore, RANGE_LABEL, RANGE_OPTIONS, type ConnectionState } from './requests.store.svelte';
  import './requests-v2.css';

  interface Props { tr: Translate; locale: Locale; onConnectionChange: (state: ConnectionState) => void }
  let { tr, locale, onConnectionChange }: Props = $props();
  const store = createRequestsStore(() => tr, (next) => onConnectionChange(next));

  function providerLabel(row: RequestLog | RequestLiveRow): string { return (row.provider_id && store.providerNameById.get(row.provider_id)) || row.provider_id || '—'; }
  function clearFilter(key: 'search' | 'status' | 'provider' | 'model' | 'key' | 'endpoint'): void {
    if (key === 'search') store.search = '';
    if (key === 'status') store.statusFilter = 'all';
    if (key === 'provider') store.providerFilter = '';
    if (key === 'model') store.modelFilter = '';
    if (key === 'key') store.keyFilter = '';
    if (key === 'endpoint') store.endpointFilter = 'all';
  }
  let pageInput = $state('');
  const pageNumbers = $derived([...new Set([1, store.currentPage - 1, store.currentPage, store.currentPage + 1, store.pageCount])]
    .filter((page) => page >= 1 && page <= store.pageCount).sort((a, b) => a - b));

  onMount(store.mount);
  onDestroy(() => { store.dispose(); });
</script>

<div class="page-head">
  <div><h1>{tr('Requests')}</h1><p class="lede">{tr('Inspect gateway traffic and debug failures.')}</p></div>
  <div class="actions">
    <button class="btn" class:live-on={store.autoRefresh} type="button" aria-pressed={store.autoRefresh} onclick={() => (store.autoRefresh = !store.autoRefresh)}><span class="live-dot" aria-hidden="true"></span>{tr('Live')}</button>
    <button class="btn" type="button" onclick={store.exportCsv}>{tr('Export CSV')}</button>
  </div>
</div>
<div class="grid-4">
  <StatsCard eyebrow={tr('Traffic')} value={store.stats ? formatCount(store.stats.total_requests, locale) : '—'} title={tr('Requests')} accent="blue" sparkline={store.stats?.series.points.map((point) => point.requests)} sparklineLabel={tr('Requests')} />
  <StatsCard eyebrow={tr('Reliability')} value={store.stats ? `${Math.round(store.stats.success_rate * 10) / 10}%` : '—'} title={tr('Success Rate')} accent="green" sparkline={store.stats?.series.points.map((point) => point.successes)} sparklineLabel={tr('Success Rate')} />
  <StatsCard eyebrow={tr('Performance')} value={store.stats?.average_latency_ms ? Math.round(store.stats.average_latency_ms) : '—'} unit={store.stats?.average_latency_ms ? 'ms' : undefined} title={tr('Avg Latency')} accent="purple" sparkline={store.stats?.series.points.map((point) => Math.round(point.average_latency_ms))} sparklineLabel={tr('Avg Latency')} />
  <StatsCard eyebrow={tr('Failures')} value={store.stats ? formatCount(store.stats.failures, locale) : '—'} title={tr('Failed')} accent="red" sparkline={store.stats?.series.points.map((point) => point.failures)} sparklineLabel={tr('Failed')} />
  <StatsCard eyebrow={tr('Traffic')} value={formatCount(store.liveActive, locale)} title={tr('Active now')} accent="blue" />
  <StatsCard eyebrow={tr('Tokens')} value={store.stats ? formatCompactTokenTotal(store.stats.input_tokens, locale) : '—'} title={tr('Input tokens')} accent="blue" sparkline={store.stats?.series.points.map((point) => point.input_tokens)} sparklineLabel={tr('Input tokens')} />
  <StatsCard eyebrow={tr('Tokens')} value={store.stats ? formatCompactTokenTotal(store.stats.output_tokens, locale) : '—'} title={tr('Output tokens')} accent="green" sparkline={store.stats?.series.points.map((point) => point.output_tokens)} sparklineLabel={tr('Output tokens')} />
  <StatsCard eyebrow={tr('Efficiency')} value={store.stats ? formatCompactTokenTotal(store.stats.cached_tokens, locale) : '—'} title={tr('Cached tokens')} accent="violet" />
</div>
<section class="panel requests-log-panel">
  <div class="sec-head">
    <div><h2>{tr('Requests')}</h2><p>{tr('Showing {count} of {total} requests', { count: store.statusFilter === 'live' ? store.visibleRows.length : store.pageRows, total: store.loading ? '—' : formatCount(store.total, locale) })}</p></div>
    <div class="req-toolbar">
      <RequestColumnVisibilityMenu {tr} layout={store.columnLayout} onToggle={store.toggleVisibleColumn} onMove={store.moveColumn} onReset={store.resetColumns} />
      <button class="btn btn--sm btn--ghost" type="button" hidden={!store.search && store.statusFilter === 'all' && !store.providerFilter && !store.modelFilter && !store.keyFilter && store.endpointFilter === 'all'} onclick={store.clearFilters}>{tr('Clear filters')}</button>
    </div>
  </div>
  <div class="filters req-filters">
    <label class="field field--inline req-filter req-filter--search"><span class="sr-only">{tr('Search requests')}</span><input class="input" type="search" maxlength="256" bind:value={store.search} aria-label={tr('Search requests')} placeholder={tr('Search model, key, provider…')} /></label>
    <label class="field field--inline req-filter">
      <span class="sr-only">{tr('Time range')}</span>
      <select class="select" aria-label={tr('Time range')} value={store.rangeFilter} onchange={(event) => { store.rangeFilter = event.currentTarget.value as typeof store.rangeFilter; }}>
        {#each RANGE_OPTIONS as option (option)}<option value={option}>{tr(RANGE_LABEL[option])}</option>{/each}
      </select>
    </label>
    <label class="field field--inline req-filter">
      <span class="sr-only">{tr('Provider')}</span>
      <select class="select" bind:value={store.providerFilter} aria-label={tr('Filter by provider')}><option value="">{tr('All providers')}</option>{#each store.providers as provider (provider.id)}<option value={provider.id}>{provider.name}</option>{/each}</select>
    </label>
    <label class="field field--inline req-filter">
      <span class="sr-only">{tr('Model')}</span>
      <select class="select" bind:value={store.modelFilter} aria-label={tr('Filter by model')}><option value="">{tr('All models')}</option>{#each store.modelOptions as model (model)}<option value={model}>{tr('Model')}: {model}</option>{/each}</select>
    </label>
    <label class="field field--inline req-filter">
      <span class="sr-only">{tr('Status')}</span>
      <select class="select" bind:value={store.statusFilter} aria-label={tr('Filter by status')}><option value="all">{tr('All statuses')}</option><option value="success">{tr('Success')}</option><option value="failure">{tr('Failure')}</option><option value="live">{tr('Live only')}</option></select>
    </label>
    <label class="field field--inline req-filter">
      <span class="sr-only">{tr('API keys')}</span>
      <select class="select" bind:value={store.keyFilter} aria-label={tr('API keys')}><option value="">{tr('API keys')}</option>{#each store.keyOptions as key (key.id)}<option value={key.id}>{tr('API keys')}: {key.name}</option>{/each}</select>
    </label>
    <label class="field field--inline req-filter">
      <span class="sr-only">{tr('Endpoint')}</span>
      <select class="select" bind:value={store.endpointFilter} aria-label={tr('Endpoint')}><option value="all">{tr('All')}</option>{#each [...new Set(store.rows.map((row) => row.client_protocol).filter(Boolean))] as protocol (protocol)}<option value={protocol}>/{String(protocol).replaceAll('_', '/')}</option>{/each}</select>
    </label>
  </div>
  <div class="active-filters mb-12">
    {#if store.search}<span class="filter-chip">{tr('Search requests')}: {store.search}<button type="button" aria-label={tr('Dismiss')} onclick={() => clearFilter('search')}>×</button></span>{/if}
    {#if store.statusFilter !== 'all'}<span class="filter-chip">{tr('Status')}: {store.statusFilter}<button type="button" aria-label={tr('Dismiss')} onclick={() => clearFilter('status')}>×</button></span>{/if}
    {#if store.providerFilter}<span class="filter-chip">{tr('Provider')}: {store.providerNameById.get(store.providerFilter) ?? store.providerFilter}<button type="button" aria-label={tr('Dismiss')} onclick={() => clearFilter('provider')}>×</button></span>{/if}
    {#if store.modelFilter}<span class="filter-chip">{tr('Model')}: {store.modelFilter}<button type="button" aria-label={tr('Dismiss')} onclick={() => clearFilter('model')}>×</button></span>{/if}
    {#if store.keyFilter}<span class="filter-chip">{tr('API keys')}: {store.keyOptions.find((key) => key.id === store.keyFilter)?.name ?? store.keyFilter}<button type="button" aria-label={tr('Dismiss')} onclick={() => clearFilter('key')}>×</button></span>{/if}
    {#if store.endpointFilter !== 'all'}<span class="filter-chip">{tr('Endpoint')}: {store.endpointFilter}<button type="button" aria-label={tr('Dismiss')} onclick={() => clearFilter('endpoint')}>×</button></span>{/if}
  </div>
  <RequestRecords {tr} {locale} rows={store.visibleRows} providers={store.providers} layout={store.columnLayout} liveClock={store.liveClock} onOpen={store.openDetail} />
  {#if store.errorMessage}<p class="form-error" role="alert">{store.errorMessage}</p>{/if}
  {#if store.partial}<p class="small muted" role="status">{tr('Partial data')}</p>{/if}
  {#if store.statusFilter !== 'live' && store.pageCount > 1}
    <nav class="pagination" aria-label={tr('Requests')}>
      <div class="page-controls">
        <button class="page-num" type="button" onclick={() => store.goToPage(store.currentPage - 1)}
          disabled={store.currentPage <= 1 || store.loading || store.loadingMore}>← {tr('Prev')}</button>
        {#each pageNumbers as page, index (page)}
          {#if index > 0 && page - pageNumbers[index - 1] > 1}<span aria-hidden="true">…</span>{/if}
          <button class="page-num" type="button" aria-label={tr('Page {current}', { current: page })}
            aria-current={page === store.currentPage ? 'page' : undefined}
            disabled={store.loading || store.loadingMore}
            onclick={() => store.goToPage(page)}>{formatCount(page, locale)}</button>
        {/each}
        <button class="page-num" type="button" onclick={() => store.goToPage(store.currentPage + 1)}
          disabled={store.currentPage >= store.pageCount || store.loading || store.loadingMore}>{tr('Next')} →</button>
      </div>
      <form class="page-controls request-page-jump" onsubmit={(event) => {
        event.preventDefault();
        store.goToPage(Number(pageInput));
        pageInput = '';
      }}>
        <input class="input" type="number" min="1" max={store.pageCount} required placeholder={String(store.currentPage)}
          aria-label={tr('Page {current}', { current: store.currentPage })} value={pageInput}
          oninput={(event) => (pageInput = event.currentTarget.value)} />
        <button class="btn btn--sm" type="submit" disabled={store.loading || store.loadingMore}>{tr('Apply')}</button>
      </form>
    </nav>
  {/if}
  <span class="stamp" aria-live="polite">{store.loading || store.loadingMore ? tr('Loading…') : tr('{count} rows', { count: store.visibleRows.length })}</span>
</section>

<RequestDetailDrawer row={store.detailRow} providerName={store.detailRow ? providerLabel(store.detailRow) : undefined} {tr} {locale} onClose={store.closeDetail} />
