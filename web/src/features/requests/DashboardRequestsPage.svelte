<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCostMicroUsd, formatCompactTokenTotal } from '../../lib/format';
  import StatsCard from '../../components/ui/StatsCard.svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import type { RequestLiveRow, RequestLog } from '../../lib/types';
  import { isLiveRequest } from '../../lib/types';
  import { requestIdentity } from './request.state';
  import { HIDEABLE_REQUEST_COLUMNS } from './request.visibility';
  import { createRequestsStore, RANGE_LABEL, RANGE_OPTIONS, type ConnectionState } from './requests.store.svelte';

  interface Props { tr: Translate; locale: Locale; onConnectionChange: (state: ConnectionState) => void }
  let { tr, locale, onConnectionChange }: Props = $props();
  const store = createRequestsStore(() => tr, (next) => onConnectionChange(next));
  let hideMenuOpen = $state(false);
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
  function onWindowKeydown(event: KeyboardEvent): void { if (event.key === 'Escape') hideMenuOpen = false; }
  function onWindowClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (hideMenuOpen && !target.closest('.menu-wrap')) hideMenuOpen = false;
  }
  onMount(() => { void store.loadFirstPage(); });
  onDestroy(() => { store.dispose(); });
</script>

<svelte:window onkeydown={onWindowKeydown} onclick={onWindowClick} />
<div class="page-head"><div><h1>{tr('Requests')}</h1><p class="lede">{tr('Inspect gateway traffic and debug failures.')}</p></div><div class="actions"><label class="check"><input type="checkbox" bind:checked={store.autoRefresh} aria-label={tr('Live')} /><span>{tr('Live')}{store.liveActive ? ' · ' + store.liveActive : ''}</span></label><button class="btn" type="button" onclick={store.exportCsv}>{tr('Export CSV')}</button></div></div>
<dl class="metrics grid-4">
  <StatsCard eyebrow={tr('Traffic')} value={store.stats ? formatCount(store.stats.total_requests, locale) : '—'} title={tr('Requests')} accent="blue" sparkline={store.stats?.series.points.map((point) => point.requests)} sparklineLabel={tr('Requests')} />
  <StatsCard eyebrow={tr('Reliability')} value={store.stats ? `${Math.round(store.stats.success_rate * 10) / 10}%` : '—'} title={tr('Success Rate')} accent="green" sparkline={store.stats?.series.points.map((point) => point.successes)} sparklineLabel={tr('Success Rate')} />
  <StatsCard eyebrow={tr('Performance')} value={store.stats?.average_latency_ms ? Math.round(store.stats.average_latency_ms) : '—'} unit={store.stats?.average_latency_ms ? 'ms' : undefined} title={tr('Avg Latency')} accent="purple" sparkline={store.stats?.series.points.map((point) => Math.round(point.average_latency_ms))} sparklineLabel={tr('Avg Latency')} />
  <StatsCard eyebrow={tr('Failures')} value={store.stats ? formatCount(store.stats.failures, locale) : '—'} title={tr('Failed')} accent="red" sparkline={store.stats?.series.points.map((point) => point.failures)} sparklineLabel={tr('Failed')} />
  <StatsCard eyebrow={tr('Traffic')} value={formatCount(store.liveActive, locale)} title={tr('Active now')} accent="blue" />
  <StatsCard eyebrow={tr('Tokens')} value={store.stats ? formatCompactTokenTotal(store.stats.input_tokens, locale) : '—'} title={tr('Input tokens')} accent="blue" sparkline={store.stats?.series.points.map((point) => point.input_tokens)} sparklineLabel={tr('Input tokens')} />
  <StatsCard eyebrow={tr('Tokens')} value={store.stats ? formatCompactTokenTotal(store.stats.output_tokens, locale) : '—'} title={tr('Output tokens')} accent="green" sparkline={store.stats?.series.points.map((point) => point.output_tokens)} sparklineLabel={tr('Output tokens')} />
  <StatsCard eyebrow={tr('Efficiency')} value={store.stats ? formatCompactTokenTotal(store.stats.cached_tokens, locale) : '—'} title={tr('Cached tokens')} accent="violet" />
</dl>
<section class="panel">
  <div class="sec-head"><div><h2>{tr('Requests')}</h2><p>{tr('Showing {count} of {total} requests', { count: store.visibleRows.length, total: store.stats ? formatCount(store.stats.total_requests, locale) : '—' })}</p></div></div>
  <div class="filters">
    <input class="input field--inline" type="search" bind:value={store.search} aria-label={tr('Search requests')} placeholder={tr('Search model, key, provider…')} />
    <select class="select" bind:value={store.statusFilter} aria-label={tr('Filter by status')}><option value="all">{tr('All statuses')}</option><option value="success">{tr('Success')}</option><option value="failure">{tr('Failure')}</option><option value="live">{tr('Live only')}</option></select>
    <select class="select" bind:value={store.providerFilter} aria-label={tr('Filter by provider')}><option value="">{tr('All providers')}</option>{#each store.providers as provider (provider.id)}<option value={provider.id}>{provider.name}</option>{/each}</select>
    <div class="menu-wrap"><button class="btn btn--sm req-vis-trigger" type="button" aria-label={tr('Show or hide columns')} aria-expanded={hideMenuOpen} onclick={() => (hideMenuOpen = !hideMenuOpen)}>{tr('Columns')} {#if Object.values(store.hiddenColumns).some(Boolean)}<span class="badge req-vis-badge">{Object.values(store.hiddenColumns).filter(Boolean).length}</span>{/if}</button>{#if hideMenuOpen}<div class="menu req-vis-dropdown">{#each HIDEABLE_REQUEST_COLUMNS as option (option.id)}<label class="check"><input type="checkbox" aria-label={tr(option.labelKey)} checked={!store.hiddenColumns[option.id]} onchange={() => store.toggleVisibleColumn(option.id)} /><span>{tr(option.labelKey)}</span></label>{/each}</div>{/if}</div>
    <div class="seg" role="group" aria-label={tr('Statistics time range')}>{#each RANGE_OPTIONS as option (option)}<button type="button" aria-pressed={store.rangeFilter === option} onclick={() => { if (store.rangeFilter !== option) { store.rangeFilter = option; void store.loadStatistics(option); } }}>{tr(RANGE_LABEL[option])}</button>{/each}</div>
  </div>
  <div class="table-wrap"><table><thead><tr><th scope="col">{tr('Time')}</th><th scope="col">{tr('Status')}</th><th scope="col">{tr('Model')}</th>{#if !store.hiddenColumns.provider}<th scope="col">{tr('Provider')}</th>{/if}{#if !store.hiddenColumns.key}<th scope="col">{tr('Key')}</th>{/if}<th scope="col" class="num">{tr('Latency')}</th><th scope="col" class="num">{tr('Tokens')}</th><th scope="col" class="num">{tr('Cost')}</th></tr></thead><tbody>
    {#each store.visibleRows as row, index (isLiveRequest(row) ? row.live_id : `${requestIdentity(row)}:${index}`)}
      <tr data-clickable onclick={() => store.openDetail(row)} tabindex="0">
        <td class="mono">{timeLabel(row)}</td>
        <td><span class="badge {statusClass(row)}">{statusText(row)}</span></td>
        <td class="mono">{row.model}{#if row.route_alias && row.route_alias !== row.model && !store.hiddenColumns.combo}<span class="chip" title={row.route_alias}>{row.route_alias}</span>{/if}{#if row.reasoning_effort}<span class="chip">{row.reasoning_effort}</span>{/if}{#if proxyLabel(row)}<span class="chip" title={proxyLabel(row)}>{proxyLabel(row)}</span>{/if}</td>
        {#if !store.hiddenColumns.provider}<td>{providerLabel(row)}</td>{/if}
        {#if !store.hiddenColumns.key}<td>{row.api_key_name || '—'}</td>{/if}
        <td class="num">{durationLabel(row)}</td>
        <td class="num">{formatCount(row.input_tokens ?? 0, locale)} / {formatCount(row.output_tokens ?? 0, locale)}{#if (row.cached_tokens ?? 0) > 0}<span class="chip">Cache: {formatCount(row.cached_tokens ?? 0, locale)}</span>{/if}</td>
        <td class="num">{formatCostMicroUsd(row.cost_micro_usd) || '—'}</td>
      </tr>
    {:else}<tr><td colspan={store.tableColumnCount} class="empty empty-state">{tr('No requests match the current filters.')}</td></tr>{/each}
  </tbody></table></div>
  <div class="modal-actions"><button class="btn btn--sm" type="button" onclick={store.prevPage} disabled={!store.cursorStack.length || store.loadingMore}>← {tr('Prev')}</button><span class="stamp">{store.loadingMore ? tr('Loading…') : tr('{count} rows', { count: store.visibleRows.length })}</span><button class="btn btn--sm" type="button" onclick={store.nextPage} disabled={!store.nextCursor || store.loadingMore}>{tr('Next')} →</button></div>
</section>

<dialog class="modal modal--drawer" open={store.detailOpen} onclose={() => (store.detailOpen = false)}>
  <div class="modal-head"><div><h2 id="req-dialog-title">{tr('Request detail')}</h2><p>{store.detailRow?.route_alias || store.detailRow?.model || tr('request')}</p></div></div>
  {#if store.detailRow}<div class="modal-body"><div class="banner {statusClass(store.detailRow) === 'badge--fail' ? 'banner--fail' : 'banner--info'}" role="alert">{statusText(store.detailRow)}{#if store.detailRow.error} · {store.detailRow.error}{/if}</div><div class="card"><div class="card-title">{tr('Request info')}</div><p class="card-sub">{providerLabel(store.detailRow)} · {durationLabel(store.detailRow)}</p></div></div>{/if}
  <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.detailOpen = false)}>{tr('Close')}</button></div>
</dialog>
