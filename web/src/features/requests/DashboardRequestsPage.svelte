<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { formatCount, formatCostMicroUsd, formatCompactTokenTotal } from '../../lib/format';
  import type { RequestLog, RequestLiveRow } from '../../lib/types';
  import { isLiveRequest } from '../../lib/types';
  import { requestIdentity } from './request.state';
  import { createRequestsStore, RANGE_LABEL, RANGE_OPTIONS, type ConnectionState } from './requests.store.svelte';

  interface Props { tr: Translate; locale: Locale; onConnectionChange: (state: ConnectionState) => void }
  let { tr, locale, onConnectionChange }: Props = $props();
  const store = createRequestsStore(() => tr, (next) => onConnectionChange(next));

  function timeLabel(row: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(row)) return tr('now');
    const d = new Date(row.created_at);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString(locale, { hour12: false });
  }
  function durationLabel(row: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(row)) { const ms = Date.now() - row.started_at_ms; return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`; }
    const ms = row.duration_ms;
    if (ms == null) return '—';
    return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
  }
  function statusClass(row: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(row)) return 'badge--warn';
    const s = row.status ?? 0;
    if (s >= 200 && s < 300) return 'badge--ok';
    if (s >= 400 && s < 500) return 'badge--warn';
    return 'badge--fail';
  }
  function statusText(row: RequestLog | RequestLiveRow): string { return isLiveRequest(row) ? tr('LIVE') : row.status ? String(row.status) : '—'; }
  function providerLabel(row: RequestLog | RequestLiveRow): string { return (row.provider_id && store.providerNameById.get(row.provider_id)) || row.provider_id || '—'; }
  onMount(() => { void store.loadFirstPage(); });
  onDestroy(() => { store.dispose(); });
</script>

<div class="page-head"><div><h1>{tr('Requests')}</h1><p class="lede">{tr('Inspect gateway traffic and debug failures.')}</p></div><div class="actions"><button class="btn" type="button" onclick={store.exportCsv}>{tr('Export CSV')}</button></div></div>

{#if store.errorMessage}
  <div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{tr('Could not load requests')}</strong><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onclick={store.loadFirstPage}>{tr('Retry')}</button></div>
{:else if store.loading}
  <div class="metrics" aria-label={tr('Loading')}>{#each Array(4) as _, i (i)}<div class="metric"><dt>{tr('Loading')}</dt><dd>—</dd></div>{/each}</div>
{:else}
  <dl class="metrics">
    <div class="metric"><dt>{tr('Requests')}</dt><dd>{store.stats ? formatCount(store.stats.total_requests, locale) : '—'}</dd><p class="sub">{store.rangeFilter}</p></div>
    <div class="metric"><dt>{tr('Success Rate')}</dt><dd>{store.stats ? `${Math.round(store.stats.success_rate * 10) / 10}%` : '—'}</dd></div>
    <div class="metric"><dt>{tr('Avg Latency')}</dt><dd>{store.stats?.average_latency_ms ? Math.round(store.stats.average_latency_ms) : '—'}<small>ms</small></dd></div>
    <div class="metric"><dt>{tr('Failed')}</dt><dd>{store.stats ? formatCount(store.stats.failures, locale) : '—'}</dd></div>
  </dl>
  <section class="panel">
    <div class="sec-head"><div><h2>{tr('Requests')}</h2><p>{tr('Showing {count} of {total} requests', { count: store.visibleRows.length, total: store.stats ? formatCount(store.stats.total_requests, locale) : '—' })}</p></div></div>
    <div class="filters">
      <input class="input field--inline" type="search" placeholder={tr('Search model, key, provider…')} aria-label={tr('Search requests')} bind:value={store.search} />
      <select class="select" bind:value={store.statusFilter} aria-label={tr('Filter by status')}><option value="all">{tr('All statuses')}</option><option value="success">{tr('Success')}</option><option value="failure">{tr('Failure')}</option><option value="live">{tr('Live only')}</option></select>
      <select class="select" bind:value={store.providerFilter} aria-label={tr('Filter by provider')}><option value="">{tr('All providers')}</option>{#each store.providers as provider (provider.id)}<option value={provider.id}>{provider.name}</option>{/each}</select>
      <div class="seg" role="group" aria-label={tr('Statistics time range')}>{#each RANGE_OPTIONS as candidate (candidate)}<button type="button" aria-pressed={store.rangeFilter === candidate} onclick={() => { if (store.rangeFilter !== candidate) { store.rangeFilter = candidate; void store.loadStatistics(candidate); } }}>{tr(RANGE_LABEL[candidate])}</button>{/each}</div>
    </div>
    <div class="table-wrap"><table><thead><tr><th scope="col">{tr('Time')}</th><th scope="col">{tr('Status')}</th><th scope="col">{tr('Model')}</th><th scope="col">{tr('Provider')}</th><th scope="col" class="num">{tr('Latency')}</th><th scope="col" class="num">{tr('Tokens')}</th><th scope="col" class="num">{tr('Cost')}</th></tr></thead><tbody>
      {#each store.visibleRows as row, index (isLiveRequest(row) ? row.live_id : `${requestIdentity(row)}:${index}`)}
        <tr data-clickable onclick={() => store.openDetail(row)} onkeydown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); store.openDetail(row); } }} tabindex="0">
          <td class="mono">{timeLabel(row)}</td>
          <td><span class="badge {statusClass(row)}">{statusText(row)}</span></td>
          <td class="mono">{row.model || '—'}{#if row.route_alias && row.route_alias !== row.model}<span class="chip">{row.route_alias}</span>{/if}</td>
          <td>{providerLabel(row)}</td>
          <td class="num">{durationLabel(row)}</td>
          <td class="num">{formatCount(row.input_tokens ?? 0, locale)} / {formatCount(row.output_tokens ?? 0, locale)}</td>
          <td class="num">{formatCostMicroUsd(row.cost_micro_usd) || '—'}</td>
        </tr>
      {:else}<tr><td colspan="7" class="empty">{tr('No requests match the current filters.')}</td></tr>{/each}
    </tbody></table></div>
    <div class="modal-actions"><button class="btn btn--sm" type="button" onclick={store.prevPage} disabled={!store.cursorStack.length || store.loadingMore}>← {tr('Prev')}</button><span class="stamp">{store.loadingMore ? tr('Loading…') : tr('{count} rows', { count: store.visibleRows.length })}</span><button class="btn btn--sm" type="button" onclick={store.nextPage} disabled={!store.nextCursor || store.loadingMore}>{tr('Next')} →</button></div>
  </section>
{/if}

<dialog class="modal modal--drawer" open={store.detailOpen} onclose={() => (store.detailOpen = false)}>
  <div class="modal-head"><div><h2>{tr('Request detail')}</h2><p>{store.detailRow ? (store.detailRow.route_alias || store.detailRow.model || tr('request')) : '—'}</p></div></div>
  {#if store.detailRow}
    <div class="modal-body">
      <div class="card"><div class="card-head"><div class="card-title">{store.detailRow.route_alias || store.detailRow.model || tr('request')}</div><span class="badge {statusClass(store.detailRow)}">{statusText(store.detailRow)}</span></div><p class="card-sub">{providerLabel(store.detailRow)} · {durationLabel(store.detailRow)}</p></div>
      <dl class="metrics"><div class="metric"><dt>{tr('Tokens in')}</dt><dd>{formatCount(store.detailRow.input_tokens ?? 0, locale)}</dd></div><div class="metric"><dt>{tr('Tokens out')}</dt><dd>{formatCount(store.detailRow.output_tokens ?? 0, locale)}</dd></div><div class="metric"><dt>{tr('Cached tokens')}</dt><dd>{formatCount(store.detailRow.cached_tokens ?? 0, locale)}</dd></div></dl>
      <div class="card"><div class="card-head"><div class="card-title">{tr('Request info')}</div></div><p class="card-sub">{tr('Time')}: {timeLabel(store.detailRow)} · {tr('Cost')}: {formatCostMicroUsd(store.detailRow.cost_micro_usd) || '—'}</p><p class="form-note">{tr('Protocols')}: {store.detailRow.client_protocol || '—'} → {store.detailRow.upstream_protocol || '—'}</p></div>
      {#if store.detailRow.error}<div class="banner banner--fail" role="alert">{store.detailRow.error}</div>{/if}
      {#if store.detailRow.request_id}<p class="form-note">{tr('Request ID')}: <code class="mono-chip">{store.detailRow.request_id}</code></p>{/if}
    </div>
  {/if}
  <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.detailOpen = false)}>{tr('Close')}</button></div>
</dialog>
