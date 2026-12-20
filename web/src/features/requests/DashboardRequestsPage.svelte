<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCostMicroUsd, formatCompactTokenTotal } from '../../lib/format';
  import StatsCard from '../../components/ui/StatsCard.svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import type { RequestLiveRow, RequestLog } from '../../lib/types';
  import { isLiveRequest } from '../../lib/types';
  import { requestIdentity } from './request.state';
  import RequestColumnVisibilityMenu from './RequestColumnVisibilityMenu.svelte';
  import {
    curlCommand,
    headerGroups,
    REQUEST_DRAWER_TABS,
    requestDocument,
    responseDocument,
    timingSegments,
    type RequestDrawerTab,
  } from './request.drawer';
  import { createRequestsStore, RANGE_LABEL, RANGE_OPTIONS, type ConnectionState } from './requests.store.svelte';
  import './requests-v2.css';

  interface Props { tr: Translate; locale: Locale; onConnectionChange: (state: ConnectionState) => void }
  let { tr, locale, onConnectionChange }: Props = $props();
  const store = createRequestsStore(() => tr, (next) => onConnectionChange(next));
  let drawerTab = $state<RequestDrawerTab>('request');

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
  function proxyLabel(row: RequestLog | RequestLiveRow): string { return row.proxy_name?.trim() || row.proxy_id?.trim() || ''; }
  function openDetail(row: RequestLog | RequestLiveRow): void { drawerTab = 'request'; store.openDetail(row); }
  function clearFilter(key: 'search' | 'status' | 'provider' | 'model' | 'key' | 'endpoint'): void {
    if (key === 'search') store.search = '';
    if (key === 'status') store.statusFilter = 'all';
    if (key === 'provider') store.providerFilter = '';
    if (key === 'model') store.modelFilter = '';
    if (key === 'key') store.keyFilter = '';
    if (key === 'endpoint') store.endpointFilter = 'all';
  }
  async function copyDetail(value: string): Promise<void> {
    const { copyText } = await import('../../lib/clipboard');
    const { showDashboardToast } = await import('../../lib/dashboard-ui');
    try {
      if (!(await copyText(value))) throw new Error('clipboard unavailable');
      showDashboardToast(tr('Copied to clipboard'));
    } catch {
      showDashboardToast(tr('Copy failed'));
    }
  }
  onMount(() => { void store.loadFirstPage(); });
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
  <div class="table-wrap"><table class="req-table"><thead><tr><th scope="col">{tr('Time')}</th><th scope="col">{tr('Status')}</th><th scope="col">{tr('Model')}</th>{#if !store.hiddenColumns.provider}<th scope="col">{tr('Provider')}</th>{/if}{#if !store.hiddenColumns.key}<th scope="col">{tr('Key')}</th>{/if}<th scope="col" class="num">{tr('Latency')}</th><th scope="col" class="num">{tr('Tokens')}</th><th scope="col" class="num">{tr('Cost')}</th></tr></thead><tbody>
    {#each store.visibleRows as row, index (isLiveRequest(row) ? row.live_id : `${requestIdentity(row)}:${index}`)}
      <tr data-clickable onclick={() => openDetail(row)} tabindex="0">
        <td class="mono">{timeLabel(row)}</td>
        <td><span class="status-code badge {statusClass(row)}">{statusText(row)}</span></td>
        <td><div class="req-model"><strong>{row.model}</strong>{#if row.request_id}<small class="req-id">{row.request_id}</small>{/if}{#if row.route_alias && row.route_alias !== row.model && !store.hiddenColumns.combo}<span class="chip" title={row.route_alias}>{row.route_alias}</span>{/if}{#if row.reasoning_effort}<span class="chip">{row.reasoning_effort}</span>{/if}{#if proxyLabel(row)}<span class="chip" title={proxyLabel(row)}>{proxyLabel(row)}</span>{/if}</div></td>
        {#if !store.hiddenColumns.provider}<td>{providerLabel(row)}</td>{/if}
        {#if !store.hiddenColumns.key}<td>{row.api_key_name || '—'}</td>{/if}
        <td class="num">{durationLabel(row)}</td>
        <td class="num">{formatCount(row.input_tokens ?? 0, locale)} / {formatCount(row.output_tokens ?? 0, locale)}{#if (row.cached_tokens ?? 0) > 0}<span class="chip">Cache: {formatCount(row.cached_tokens ?? 0, locale)}</span>{/if}</td>
        <td class="num">{formatCostMicroUsd(row.cost_micro_usd) || '—'}</td>
      </tr>
    {:else}<tr><td colspan={store.tableColumnCount} class="empty empty-state">{tr('No requests match the current filters.')}</td></tr>{/each}
  </tbody></table></div>
  <div class="pagination">
    <div class="page-controls">
      <button class="page-num" type="button" onclick={store.prevPage} disabled={!store.cursorStack.length || store.loadingMore}>← {tr('Prev')}</button>
      <button class="page-num" type="button" onclick={store.nextPage} disabled={!store.nextCursor || store.loadingMore}>{tr('Next')} →</button>
    </div>
    <span class="stamp">{store.loadingMore ? tr('Loading…') : tr('{count} rows', { count: store.visibleRows.length })}</span>
  </div>
</section>

<dialog class="modal modal--drawer request-detail-drawer" open={store.detailOpen} onclose={() => (store.detailOpen = false)}>
  <div class="modal-head">
    <div style="min-width:0"><h2 id="req-dialog-title">{tr('Request detail')}</h2><p>{store.detailRow?.request_id ?? store.detailRow?.id ?? tr('Request')} · {store.detailRow?.model ?? ''}</p></div>
  </div>
  {#if store.detailRow}
    <div class="modal-body">
      <div class="drawer-tabs" role="tablist" aria-label={tr('Request detail')}>
        {#each REQUEST_DRAWER_TABS as tab (tab.id)}
          <button type="button" role="tab" aria-selected={drawerTab === tab.id} onclick={() => (drawerTab = tab.id)}>{tr(tab.labelKey)}</button>
        {/each}
      </div>

      {#if drawerTab === 'request'}
        <h3 class="field-label mb-8">{tr('Request info')}</h3>
        <dl class="kv mb-12">
          <div><dt>{tr('Status')}</dt><dd><span class="code {statusClass(store.detailRow) === 'badge--ok' ? 'code--ok' : 'code--fail'}">{statusText(store.detailRow)}</span></dd></div>
          <div><dt>{tr('Time')}</dt><dd>{timeLabel(store.detailRow)} · {durationLabel(store.detailRow)}</dd></div>
          <div><dt>{tr('Model')}</dt><dd class="mono">{store.detailRow.model}</dd></div>
          <div><dt>{tr('Provider')}</dt><dd>{providerLabel(store.detailRow)}</dd></div>
          <div><dt>{tr('API key')}</dt><dd>{store.detailRow.api_key_name ?? '—'}</dd></div>
        </dl>
        {#if store.detailRow.error}<div class="error-box mb-12">{store.detailRow.error}</div>{/if}
        <h3 class="field-label mb-8">{tr('Request')}</h3>
        <pre class="json-block">{JSON.stringify(requestDocument(store.detailRow), null, 2)}</pre>
      {:else if drawerTab === 'response'}
        {#if (store.detailRow.status ?? 0) >= 400}<div class="error-box mb-12"><strong>{statusText(store.detailRow)}</strong><br />{store.detailRow.error ?? tr('Response')}</div>{/if}
        <div class="pill-row mb-12"><span class="chip">{formatCount(store.detailRow.input_tokens ?? 0, locale)} in</span><span class="chip">{formatCount(store.detailRow.output_tokens ?? 0, locale)} out</span><span class="chip">{formatCostMicroUsd(store.detailRow.cost_micro_usd, locale)}</span></div>
        <pre class="json-block">{JSON.stringify(responseDocument(store.detailRow), null, 2)}</pre>
      {:else if drawerTab === 'headers'}
        {#each headerGroups(store.detailRow, providerLabel(store.detailRow)) as group, groupIndex (groupIndex)}
          <div class="header-group-title">{tr(group.titleKey)}</div>
          <div class="table-wrap"><table><thead><tr><th scope="col">{tr('Headers')}</th><th scope="col">{tr('Request')}</th></tr></thead><tbody>
            {#each group.rows as [name, value] (name)}<tr><td class="mono small">{name}</td><td class="mono small wrap">{value}</td></tr>{/each}
          </tbody></table></div>
        {/each}
      {:else}
        <div class="row row--between mb-8"><strong>{tr('Timing')}</strong><strong class="mono">{durationLabel(store.detailRow)}</strong></div>
        <div class="timing-stack" role="img" aria-label={tr('Timing')}>
          {#each timingSegments(store.detailRow) as segment (segment.labelKey)}<span class="tone-{segment.tone}" style="width:{segment.percent}%" title={tr(segment.labelKey)}></span>{/each}
        </div>
        {#each timingSegments(store.detailRow) as segment (segment.labelKey)}
          <div class="timing-row"><span class="lbl"><span class="timing-swatch tone-{segment.tone}"></span>{tr(segment.labelKey)}</span><span class="mono">{segment.ms} ms · {segment.percent}%</span></div>
        {/each}
        <div class="divider"></div>
        <dl class="kv"><div><dt>{tr('Retry')}</dt><dd>{isLiveRequest(store.detailRow) ? '—' : (store.detailRow.status ?? 0) >= 400 ? tr('Failed') : 0}</dd></div></dl>
        <p class="form-note mt-12">{tr('Timing is estimated from total latency.')}</p>
      {/if}
    </div>
  {/if}
  <div class="modal-actions">
    <button class="btn btn--ghost" type="button" onclick={() => void copyDetail(curlCommand(store.detailRow!))} disabled={!store.detailRow}>{tr('Copy cURL')}</button>
    <span class="spacer"></span>
    <button class="btn" type="button" onclick={() => (store.detailOpen = false)}>{tr('Close')}</button>
    <button class="btn btn--solid" type="button" onclick={() => void copyDetail(store.detailRow?.request_id ?? store.detailRow?.id ?? '')} disabled={!store.detailRow}>{tr('Copy ID')}</button>
  </div>
</dialog>
