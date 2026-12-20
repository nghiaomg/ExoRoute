<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCostMicroUsd, formatCompactTokenTotal } from '../../lib/format';
  import StatsCard from '../../components/ui/StatsCard.svelte';
  import MobileRecordList from '../../components/ui/MobileRecordList.svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import type { RequestLiveRow, RequestLog } from '../../lib/types';
  import { isLiveRequest } from '../../lib/types';
  import { requestIdentity } from './request.state';
  import { modelLogoSrc } from './model-logo-source';
  import { providerLogo } from '../../lib/provider-logo';
  import RequestColumnVisibilityMenu from './RequestColumnVisibilityMenu.svelte';
  import RequestDetailDrawer from '../../components/ui/RequestDetailDrawer.svelte';
  import { createRequestsStore, RANGE_LABEL, RANGE_OPTIONS, type ConnectionState } from './requests.store.svelte';
  import './requests-v2.css';

  interface Props { tr: Translate; locale: Locale; onConnectionChange: (state: ConnectionState) => void }
  let { tr, locale, onConnectionChange }: Props = $props();
  const store = createRequestsStore(() => tr, (next) => onConnectionChange(next));

  function timeLabel(row: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(row)) return tr('now');
    const date = new Date(row.created_at);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString(locale, { hour12: false });
  }
  function durationLabel(row: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(row)) { const ms = Date.now() - row.started_at_ms; return ms >= 1000 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms) + ' ms'; }
    if (row.duration_ms == null) return '—';
    return row.duration_ms >= 1000 ? (row.duration_ms / 1000).toFixed(1) + ' s' : formatCount(row.duration_ms, locale) + ' ms';
  }
  function statusClass(row: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(row)) return 'badge--warn';
    const status = row.status ?? 0;
    if (status >= 200 && status < 300) return 'badge--ok';
    if (status >= 400 && status < 500) return 'badge--warn';
    return 'badge--fail';
  }
  function statusText(row: RequestLog | RequestLiveRow): string { return isLiveRequest(row) ? tr('LIVE') : row.status ? String(row.status) : '—'; }
  function providerLabel(row: RequestLog | RequestLiveRow): string { return (row.provider_id && store.providerNameById.get(row.provider_id)) || row.provider_id || '—'; }
  const providerLogoById = $derived(new Map(store.providers.map((p) => [p.id, providerLogo(p.logo_url, p.adapter_id, p.id, p.name)])));
  function rowLogoSrc(row: RequestLog | RequestLiveRow): string | null { return (row.provider_id && providerLogoById.get(row.provider_id)) || modelLogoSrc(row.model); }
  function proxyLabel(row: RequestLog | RequestLiveRow): string { return row.proxy_name?.trim() || row.proxy_id?.trim() || ''; }
  function clearFilter(key: 'search' | 'status' | 'provider' | 'model' | 'key' | 'endpoint'): void {
    if (key === 'search') store.search = '';
    if (key === 'status') store.statusFilter = 'all';
    if (key === 'provider') store.providerFilter = '';
    if (key === 'model') store.modelFilter = '';
    if (key === 'key') store.keyFilter = '';
    if (key === 'endpoint') store.endpointFilter = 'all';
  }
  onMount(() => { void store.loadFirstPage(); });
  onDestroy(() => { store.dispose(); });
</script>

{#snippet requestCard(row: RequestLog | RequestLiveRow)}
  <span class="flex min-w-0 items-center justify-between gap-2">
    <span class="flex min-w-0 items-center gap-2">
      <span class="status-code badge {statusClass(row)}">{statusText(row)}</span>
      <strong class="truncate text-[13px] font-semibold">{row.model}</strong>
    </span>
    <span class="shrink-0 font-mono text-[11px] text-muted">{timeLabel(row)}</span>
  </span>
  <span class="flex min-w-0 flex-wrap items-center gap-1.5 text-[12px] text-muted">
    <span>{providerLabel(row)}</span>
    <span aria-hidden="true">·</span>
    <span>{durationLabel(row)}</span>
    <span aria-hidden="true">·</span>
    <span>{formatCount(row.input_tokens ?? 0, locale)} / {formatCount(row.output_tokens ?? 0, locale)}</span>
    <span aria-hidden="true">·</span>
    <span>{formatCostMicroUsd(row.cost_micro_usd) || '—'}</span>
  </span>
{/snippet}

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
<section class="panel">
  <div class="sec-head">
    <div><h2>{tr('Requests')}</h2><p>{tr('Showing {count} of {total} requests', { count: store.visibleRows.length, total: store.stats ? formatCount(store.stats.total_requests, locale) : '—' })}</p></div>
    <div class="req-toolbar">
      <RequestColumnVisibilityMenu {tr} hiddenColumns={store.hiddenColumns} onToggleColumn={(column) => store.toggleVisibleColumn(column)} />
      <button class="btn btn--sm btn--ghost" type="button" hidden={!store.search && store.statusFilter === 'all' && !store.providerFilter && !store.modelFilter && !store.keyFilter && store.endpointFilter === 'all'} onclick={store.clearFilters}>{tr('Clear filters')}</button>
    </div>
  </div>
  <div class="filters">
    <label class="field field--inline" style="flex:1 1 260px"><span class="sr-only">{tr('Search requests')}</span><input class="input" type="search" bind:value={store.search} aria-label={tr('Search requests')} placeholder={tr('Search model, key, provider…')} /></label>
    <label class="field field--inline" style="flex:0 1 150px">
      <span class="sr-only">{tr('Time range')}</span>
      <select class="select" aria-label={tr('Time range')} value={store.rangeFilter} onchange={(event) => { store.rangeFilter = event.currentTarget.value as typeof store.rangeFilter; void store.loadStatistics(store.rangeFilter); }}>
        {#each RANGE_OPTIONS as option (option)}<option value={option}>{tr(RANGE_LABEL[option])}</option>{/each}
      </select>
    </label>
    <label class="field field--inline" style="flex:0 1 190px">
      <span class="sr-only">{tr('Provider')}</span>
      <select class="select" bind:value={store.providerFilter} aria-label={tr('Filter by provider')}><option value="">{tr('All providers')}</option>{#each store.providers as provider (provider.id)}<option value={provider.id}>{provider.name}</option>{/each}</select>
    </label>
    <label class="field field--inline" style="flex:0 1 210px">
      <span class="sr-only">{tr('Model')}</span>
      <select class="select" bind:value={store.modelFilter} aria-label={tr('Filter by model')}><option value="">{tr('All models')}</option>{#each store.modelOptions as model (model)}<option value={model}>{tr('Model')}: {model}</option>{/each}</select>
    </label>
    <label class="field field--inline" style="flex:0 1 170px">
      <span class="sr-only">{tr('Status')}</span>
      <select class="select" bind:value={store.statusFilter} aria-label={tr('Filter by status')}><option value="all">{tr('All statuses')}</option><option value="success">{tr('Success')}</option><option value="failure">{tr('Failure')}</option><option value="live">{tr('Live only')}</option></select>
    </label>
    <label class="field field--inline" style="flex:0 1 200px">
      <span class="sr-only">{tr('API keys')}</span>
      <select class="select" bind:value={store.keyFilter} aria-label={tr('API keys')}><option value="">{tr('API keys')}</option>{#each store.keyOptions as key (key.id)}<option value={key.id}>{tr('API keys')}: {key.name}</option>{/each}</select>
    </label>
    <label class="field field--inline" style="flex:0 1 180px">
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
  <div class="table-wrap max-[720px]:hidden"><table class="req-table"><thead><tr><th scope="col">{tr('Time')}</th><th scope="col">{tr('Status')}</th><th scope="col">{tr('Model')}</th>{#if !store.hiddenColumns.provider}<th scope="col">{tr('Provider')}</th>{/if}{#if !store.hiddenColumns.key}<th scope="col">{tr('Key')}</th>{/if}<th scope="col" class="num">{tr('Latency')}</th><th scope="col" class="num">{tr('Tokens')}</th><th scope="col" class="num">{tr('Cost')}</th></tr></thead><tbody>
    {#each store.visibleRows as row, index (isLiveRequest(row) ? row.live_id : `${requestIdentity(row)}:${index}`)}
      <tr data-clickable onclick={() => store.openDetail(row)} tabindex="0">
        <td class="mono">{timeLabel(row)}</td>
        <td><span class="status-code badge {statusClass(row)}">{statusText(row)}</span></td>
        <td><div class="req-model">{#if rowLogoSrc(row)}<img class="req-model-logo" src={rowLogoSrc(row)} alt="" loading="lazy" referrerpolicy="no-referrer" />{/if}<div class="req-model-text"><strong>{row.model}</strong>{#if row.request_id}<small class="req-id">{row.request_id}</small>{/if}{#if row.route_alias && row.route_alias !== row.model && !store.hiddenColumns.combo}<span class="chip" title={row.route_alias}>{row.route_alias}</span>{/if}{#if row.reasoning_effort}<span class="chip">{row.reasoning_effort}</span>{/if}{#if proxyLabel(row)}<span class="chip" title={proxyLabel(row)}>{proxyLabel(row)}</span>{/if}</div></div></td>
        {#if !store.hiddenColumns.provider}<td>{providerLabel(row)}</td>{/if}
        {#if !store.hiddenColumns.key}<td>{row.api_key_name || '—'}</td>{/if}
        <td class="num">{durationLabel(row)}</td>
        <td class="num">{formatCount(row.input_tokens ?? 0, locale)} / {formatCount(row.output_tokens ?? 0, locale)}{#if (row.cached_tokens ?? 0) > 0}<span class="chip">Cache: {formatCount(row.cached_tokens ?? 0, locale)}</span>{/if}</td>
        <td class="num">{formatCostMicroUsd(row.cost_micro_usd) || '—'}</td>
      </tr>
    {:else}<tr><td colspan={store.tableColumnCount} class="empty empty-state">{tr('No requests match the current filters.')}</td></tr>{/each}
  </tbody></table></div>
  <div class="px-1 min-[721px]:hidden">
    <MobileRecordList items={store.visibleRows} itemKey={(row, index) => isLiveRequest(row) ? row.live_id : `${requestIdentity(row)}:${index}`} label={tr('Requests')} onOpen={(row) => store.openDetail(row)} emptyText={tr('No requests match the current filters.')} content={requestCard} />
  </div>
  <div class="pagination">
    <div class="page-controls">
      <button class="page-num" type="button" onclick={store.prevPage} disabled={!store.cursorStack.length || store.loadingMore}>← {tr('Prev')}</button>
      <button class="page-num" type="button" onclick={store.nextPage} disabled={!store.nextCursor || store.loadingMore}>{tr('Next')} →</button>
    </div>
    <span class="stamp">{store.loadingMore ? tr('Loading…') : tr('{count} rows', { count: store.visibleRows.length })}</span>
  </div>
</section>

<RequestDetailDrawer open={store.detailOpen} row={store.detailRow} providerName={store.detailRow ? providerLabel(store.detailRow) : undefined} {tr} {locale} onClose={() => (store.detailOpen = false)} />
