<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Dialog from "../../components/ui/Dialog.svelte";
  import StatsCard from "../../components/ui/StatsCard.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCostMicroUsd, formatCompactTokenTotal } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import type { RequestLiveRow, RequestLog } from '../../lib/types';
  import { isLiveRequest } from '../../lib/types';
  import { requestIdentity } from './request.state';
  import { modelLogoSrc } from './model-logo';
  import { Network } from '@lucide/svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import Input from '../../components/ui/Input.svelte';
  import RequestColumnVisibilityMenu from './RequestColumnVisibilityMenu.svelte';
  import { createRequestsStore, RANGE_LABEL, RANGE_OPTIONS, type ConnectionState } from './requests.store.svelte';

  interface Props {
    tr: Translate;
    locale: Locale;
    onConnectionChange: (state: ConnectionState) => void;
  }
  let { tr, locale, onConnectionChange }: Props = $props();
  const store = createRequestsStore(() => tr, (next) => onConnectionChange(next));

  function timeLabel(row: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(row)) return tr('now');
    const d = new Date(row.created_at);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString(locale, { hour12: false });
  }
  function durationLabel(row: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(row)) {
      const ms = Date.now() - row.started_at_ms;
      return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
    }
    const ms = row.duration_ms;
    if (ms == null) return '—';
    return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
  }
  function statusClass(row: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(row)) return 'progress';
    const s = row.status ?? 0;
    if (s >= 200 && s < 300) return 'complete';
    if (s >= 400 && s < 500) return 'progress';
    return 'error';
  }
  function statusText(row: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(row)) return tr('LIVE');
    return row.status ? String(row.status) : '—';
  }
  function cacheTokens(row: RequestLog | RequestLiveRow): number | null {
    const cache = row.cached_tokens ?? row.cache_input_tokens ?? null;
    return cache != null && cache > 0 ? cache : null;
  }
  function providerLabel(row: RequestLog | RequestLiveRow): string {
    return (row.provider_id && store.providerNameById.get(row.provider_id)) || row.provider_id || '—';
  }

  onMount(() => { void store.loadFirstPage(); });
  onDestroy(() => { store.dispose(); });
</script>

<div class="page-heading">
  <div class="heading-copy">
    <h1>{tr('Requests')}</h1>
    <p>{tr('Inspect gateway traffic and debug failures.')}</p>
  </div>
  <div class="heading-actions">
    <label class="switch inline-flex items-center gap-2 cursor-pointer" title={tr('Stream live requests')}>
      <Input type="checkbox" bind:checked={store.autoRefresh} />
      <span class="switch-track"><span class="switch-thumb"></span></span>
      <span class="text-muted text-meta font-medium">{tr('Live')}{store.liveActive ? ` · ${store.liveActive}` : ''}</span>
    </label>
    <Button class="action-button" type="button" onclick={store.exportCsv}>
      <span class="button-icon"><svg class="icon"><use href="#i-download" /></svg></span>
      <span class="button-label">{tr('Export CSV')}</span>
    </Button>
  </div>
</div>

{#if store.errorMessage}
  <section class="course-card surface" aria-label={tr('Load error')}>
    <div class="card-title-row"><h2>{tr('Could not load requests')}</h2></div>
    <p class="card-subtitle">{store.errorMessage}</p>
    <div class="modal-actions">
      <Button class="page-action primary" type="button" onclick={store.loadFirstPage}>{tr('Retry')}</Button>
    </div>
  </section>
{:else if store.loading}
  <section class="stats-grid" aria-label={tr('Loading')}>
    {#each [0, 1, 2, 3] as i (i)}<StatsCard skeleton />{/each}
  </section>
{:else}
  <div class="page-surface">
    <section class="stats-grid" aria-label={tr('Request overview')}>
      <StatsCard eyebrow={tr('Traffic')} badge={{ text: store.stats ? store.rangeFilter : undefined }} value={store.stats ? formatCount(store.stats.total_requests, locale) : '—'} title={tr('Requests')} trend={tr('{range} window', { range: store.rangeFilter })} />
      <StatsCard eyebrow={tr('Reliability')} badge={{ tone: 'success', text: store.stats ? `${Math.round(store.stats.success_rate * 10) / 10}%` : undefined }} value={store.stats ? `${Math.round(store.stats.success_rate * 10) / 10}%` : '—'} title={tr('Success Rate')} trend={tr('2xx responses')} />
      <StatsCard eyebrow={tr('Performance')} badge={{ tone: 'success', text: store.stats?.latency.p50_ms ? `↓ ${Math.round(store.stats.latency.p50_ms)} ms` : undefined }} value={store.stats?.average_latency_ms ? Math.round(store.stats.average_latency_ms) : '—'} unit={store.stats?.average_latency_ms ? 'ms' : undefined} title={tr('Avg Latency')} trend={tr('p50 {value}', { value: store.stats?.latency.p50_ms ? `${Math.round(store.stats.latency.p50_ms)} ms` : '—' })} />
      <StatsCard eyebrow={tr('Failures')} value={store.stats ? formatCount(store.stats.failures, locale) : '—'} title={tr('Failed')} trend={tr('4xx + 5xx responses')} />
      <StatsCard eyebrow={tr('Traffic')} badge={{ tone: 'dot', text: String(store.liveActive) }} value={formatCount(store.liveActive, locale)} title={tr('Active now')} trend={tr('in-progress requests')} />
      <StatsCard eyebrow={tr('Tokens')} value={store.stats ? formatCompactTokenTotal(store.stats.input_tokens, locale) : '—'} title={tr('Input tokens')} trend={tr('{range} window', { range: store.rangeFilter })} />
      <StatsCard eyebrow={tr('Tokens')} value={store.stats ? formatCompactTokenTotal(store.stats.output_tokens, locale) : '—'} title={tr('Output tokens')} trend={tr('{range} window', { range: store.rangeFilter })} />
      <StatsCard eyebrow={tr('Efficiency')} value={store.stats ? formatCompactTokenTotal(store.stats.cached_tokens, locale) : '—'} title={tr('Cached tokens')} trend={`${tr('Cache ratio')} ${store.stats ? `${Math.round(store.stats.cache_ratio * 10) / 10}%` : '—'}`} />
    </section>

    <section class="course-card surface flex flex-col" id="req-board" aria-labelledby="requests-heading">
      <div class="card-title-row">
        <h2 id="requests-heading">{tr('Requests')}</h2>
      </div>
      <p class="card-subtitle">{#key `${store.visibleRows.length}:${store.stats?.total_requests ?? ''}:${store.metrics.successRate}`}<span class="req-number">{tr('Showing {count} of {total} requests', { count: store.visibleRows.length, total: store.stats ? formatCount(store.stats.total_requests, locale) : '—' })}{store.metrics.successRate !== null ? ` · ${tr('page success {percent}%', { percent: Math.round(store.metrics.successRate) })}` : ''}</span>{/key}</p>
      <div class="page-toolbar mt-3 gap-2">
        <Input class="w-[min(300px,100%)] flex-[1_1_220px]" type="search" placeholder={tr('Search model, key, provider…')} aria-label={tr('Search requests')} bind:value={store.search} oninput={() => store.onSearchInput()} />
        <SelectOptions
          class="req-select"
         
          bind:value={store.statusFilter}
          items={[{ label: tr('All statuses'), value: 'all' }, { label: tr('Success'), value: 'success' }, { label: tr('Failure'), value: 'failure' }, { label: '2xx', value: '2xx' }, { label: '4xx', value: '4xx' }, { label: '5xx', value: '5xx' }, { label: tr('Live only'), value: 'live' }]}
          onValueChange={() => store.onStatusChange()} />
        display={{ ariaLabel: tr('Filter by status') }} />
        <SelectOptions
          class="req-select"
         
          bind:value={store.providerFilter}
          items={[{ label: tr('All providers'), value: 'all' }, ...store.providers.map((provider) => ({ label: provider.name, value: provider.id }))]}
          onValueChange={() => { store.cursorStack = []; void store.loadPage(null, false); }}
        display={{ ariaLabel: tr('Filter by provider') }} />
        <div class="inline-flex shrink-0 gap-0.5 rounded-[10px] border border-line bg-surface-sunken p-[3px]" role="group" aria-label={tr('Statistics time range')}>
          {#each RANGE_OPTIONS as candidate (candidate)}
            <Button
              type="button"
              stateClasses={{ active: store.rangeFilter === candidate }}
              aria-pressed={store.rangeFilter === candidate}
              onclick={() => store.onRangeChange(candidate)}
              class="h-7 rounded-[7px] border-0 px-2.5 text-[13px] font-medium text-dash-body cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-db-accent-ring {store.rangeFilter === candidate ? 'bg-surface text-ink font-semibold' : 'bg-transparent text-muted hover:bg-db-tint-strong'}"
            >{tr(RANGE_LABEL[candidate])}</Button>
          {/each}
        </div>
        <RequestColumnVisibilityMenu tr={tr} hiddenColumns={store.hiddenColumns} onToggleColumn={store.toggleVisibleColumn} />
      </div>

      {#if store.scanTruncated}
        <p class="requests-scan-note" role="status">{tr('Search stopped after scanning the newest matching window; older matches may exist. Narrow the time range or add a filter.')}</p>
      {/if}

      <p class="requests-swipe-hint">{tr('Swipe horizontally to see more columns')}</p>
      <div class="req-table-wrap mt-3.5 border-y border-line bg-db-tint" role="region" aria-label={tr('Requests table, scroll horizontally')} tabindex="0">
        <table class="w-full border-collapse min-w-[940px]">
          <thead>
            <tr>
              <th class="border-b border-line bg-db-tint px-3.5 py-[11px] text-left text-muted text-caption font-semibold tracking-[0.04em] whitespace-nowrap">{tr('Time')}</th>
              <th class="border-b border-line bg-db-tint px-3.5 py-[11px] text-left text-muted text-caption font-semibold tracking-[0.04em] whitespace-nowrap">{tr('Status')}</th>
              <th class="border-b border-line bg-db-tint px-3.5 py-[11px] text-left text-muted text-caption font-semibold tracking-[0.04em] whitespace-nowrap">{tr('Model')}</th>
              {#if !store.hiddenColumns.provider}<th class="border-b border-line bg-db-tint px-3.5 py-[11px] text-left text-muted text-caption font-semibold tracking-[0.04em] whitespace-nowrap">{tr('Provider')}</th>{/if}
              {#if !store.hiddenColumns.key}<th class="border-b border-line bg-db-tint px-3.5 py-[11px] text-left text-muted text-caption font-semibold tracking-[0.04em] whitespace-nowrap">{tr('Key')}</th>{/if}
              <th class="border-b border-line bg-db-tint px-3.5 py-[11px] text-right text-muted text-caption font-semibold tracking-[0.04em] whitespace-nowrap tabular-nums">{tr('Latency')}</th>
              <th class="border-b border-line bg-db-tint px-3.5 py-[11px] text-right text-muted text-caption font-semibold tracking-[0.04em] whitespace-nowrap tabular-nums">{tr('Tokens')}</th>
              <th class="border-b border-line bg-db-tint px-3.5 py-[11px] text-right text-muted text-caption font-semibold tracking-[0.04em] whitespace-nowrap tabular-nums">{tr('Cost')}</th>
            </tr>
          </thead>
          <tbody>
            {#each store.visibleRows as row, index (isLiveRequest(row) ? row.live_id : requestIdentity(row))}
              {@const modelLogo = modelLogoSrc(row.model)}
              {@const proxyLabel = row.proxy_name?.trim() || row.proxy_id?.trim() || ''}
              <tr class:req-live={isLiveRequest(row)} onclick={() => store.openDetail(row)} onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); store.openDetail(row); } }} tabindex="0" role="button" aria-label={tr('Open request detail')} style="--row-i:{index}" class="req-row group/row cursor-pointer transition-colors duration-150 hover:bg-db-tint-strong focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-[-2px] {isLiveRequest(row) ? 'bg-db-accent-tint hover:bg-db-accent-tint' : ''}">
                <td class="border-b border-db-tint-strong px-3.5 py-2.5 text-muted text-dash-body whitespace-nowrap tabular-nums group-hover/row:text-ink group-last/row:border-b-0 {isLiveRequest(row) ? 'text-db-danger! font-semibold' : ''}">{#if isLiveRequest(row)}<span class="me-1.5 inline-block size-2 rounded-full bg-accent align-[1px] animate-req-pulse"></span>{/if}{timeLabel(row)}</td>
                <td class="border-b border-db-tint-strong px-3.5 py-2.5 text-muted text-dash-body whitespace-nowrap group-last/row:border-b-0"><span class="status {statusClass(row)}">{statusText(row)}</span></td>
                <td class="border-b border-db-tint-strong px-3.5 py-2.5 text-muted text-dash-body whitespace-nowrap group-last/row:border-b-0">
                  <span class="inline-flex min-w-0 items-center gap-2">
                    {#if modelLogo}<img class="block w-5 h-5 shrink-0 object-contain" src={modelLogo} alt="" aria-hidden="true" />{/if}
                  <span class="req-model-text text-ink font-medium transition-colors duration-150 group-hover/row:text-accent">{row.model || '—'}</span>
                  {#if row.route_alias && row.route_alias !== row.model && !store.hiddenColumns.combo}
                    <span class="req-chip inline-flex items-center max-w-[150px] overflow-hidden px-[7px] py-0.5 rounded-full border border-db-accent-line bg-db-tint-strong text-ink text-caption font-semibold leading-[1.25] whitespace-nowrap" title={row.route_alias}>{row.route_alias}</span>
                  {/if}
                  {#if row.reasoning_effort}
                    <span class="req-chip inline-flex items-center px-1.5 py-0.5 rounded-full border border-db-accent-line bg-db-accent-tint text-accent-strong text-caption font-semibold leading-[1.25] uppercase" title={row.reasoning_effort}>{row.reasoning_effort}</span>
                  {/if}
                  {#if proxyLabel}
                    <span class="req-chip inline-flex items-center gap-1 max-w-[150px] overflow-hidden px-[7px] py-0.5 rounded-full border border-info/30 bg-info/10 text-info! text-caption font-semibold leading-[1.25] whitespace-nowrap [&_svg]:shrink-0" title={proxyLabel}><Network size={10} aria-hidden="true" />{proxyLabel}</span>
                  {/if}
                  </span>
                </td>
                {#if !store.hiddenColumns.provider}<td class="border-b border-db-tint-strong px-3.5 py-2.5 text-muted text-dash-body whitespace-nowrap group-last/row:border-b-0">{providerLabel(row)}</td>{/if}
                {#if !store.hiddenColumns.key}<td class="border-b border-db-tint-strong px-3.5 py-2.5 text-muted text-dash-body whitespace-nowrap group-last/row:border-b-0">{row.api_key_name || '—'}</td>{/if}
                <td class="border-b border-db-tint-strong px-3.5 py-2.5 text-right text-muted text-dash-body whitespace-nowrap tabular-nums group-last/row:border-b-0">{durationLabel(row)}</td>
                <td class="border-b border-db-tint-strong px-3.5 py-2.5 text-right text-muted text-dash-body whitespace-nowrap tabular-nums group-last/row:border-b-0">
                  {#key row.input_tokens ?? 0}<span class="req-number text-info! font-semibold">{formatCount(row.input_tokens ?? 0, locale)}</span>{/key}
                  <span class="mx-1 text-text-dim">/</span>
                  {#key row.output_tokens ?? 0}<span class="req-number text-violet! font-semibold">{formatCount(row.output_tokens ?? 0, locale)}</span>{/key}
                  {#if cacheTokens(row) !== null}
                    <span class="req-chip inline-flex ms-[7px] px-[7px] py-0.5 rounded-full bg-chart-good/12! text-chart-good! text-caption font-semibold">{tr('Cache: {count}', { count: formatCount(cacheTokens(row) ?? 0, locale) })}</span>
                  {/if}
                </td>
                <td class="border-b border-db-tint-strong px-3.5 py-2.5 text-right text-muted text-dash-body whitespace-nowrap tabular-nums group-last/row:border-b-0">{formatCostMicroUsd(row.cost_micro_usd) || '—'}</td>
              </tr>
            {:else}
              <tr><td colspan={store.tableColumnCount} class="border-b border-db-tint-strong px-3.5 py-2.5 text-muted text-dash-body group-last/row:border-b-0"><div class="empty-state flush">{tr('No requests match the current filters.')}</div></td></tr>
            {/each}
          </tbody>
        </table>
      </div>

      <div class="mt-3.5 flex items-center justify-center gap-3.5">
        <Button class="page-action disabled:opacity-55" type="button" onclick={store.prevPage} disabled={!store.cursorStack.length || store.loadingMore}>← {tr('Prev')}</Button>
        <span class="text-muted text-meta tabular-nums">{store.loadingMore ? tr('Loading…') : tr('{count} rows', { count: store.visibleRows.length })}</span>
        <Button class="page-action disabled:opacity-55" type="button" onclick={store.nextPage} disabled={!store.nextCursor || store.loadingMore}>{tr('Next')} →</Button>
      </div>
    </section>
  </div>
{/if}

<Dialog copy={{ title: tr('Request detail'), closeLabel: tr('Close dialog') }} 
    open={store.detailOpen}
   
    ariaLabelledBy="req-dialog-title"
   
    variant='drawer'
    actions={{ onClose: () => { store.detailOpen = false; } }}
  >
    <p class="text-muted text-meta m-0">{store.detailRow ? (store.detailRow.route_alias || store.detailRow.model || tr('request')) : '—'}</p>
    {#if store.detailRow}
      {@const live = isLiveRequest(store.detailRow)}
      {@const status = live ? 'LIVE' : String(store.detailRow.status ?? '—')}
      <div class="grid gap-[18px]">
        <section class="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-line bg-db-tint px-3.5 py-3 max-nav:flex-wrap" aria-label={tr('Request summary')}>
          <span
            class="shrink-0 rounded-lg px-[9px] py-[5px] text-meta font-bold {live || (!live && (store.detailRow.status ?? 0) >= 200 && (store.detailRow.status ?? 0) < 300) ? '' : (!live && (store.detailRow.status ?? 0) >= 400 ? 'bg-[color-mix(in_srgb,var(--db-danger)_10%,var(--surface))] text-db-danger' : 'bg-db-accent-tint text-accent-strong')} {!live && (store.detailRow.status ?? 0) >= 200 && (store.detailRow.status ?? 0) < 300 ? 'bg-[color-mix(in_srgb,var(--chart-good)_12%,var(--surface))] text-chart-good' : ''}"
            aria-label={tr('Status')}
          >{status}</span>
          <div class="grid min-w-0 gap-[3px]">
            <strong class="text-ink text-label [overflow-wrap:anywhere]">{store.detailRow.route_alias || store.detailRow.model || tr('request')}</strong>
            <span class="text-muted text-meta">{providerLabel(store.detailRow)}{store.detailRow.model && store.detailRow.route_alias ? ` · ${store.detailRow.model}` : ''}</span>
          </div>
          <span class="ms-auto text-ink font-mono text-label tabular-nums">{durationLabel(store.detailRow)}</span>
        </section>

        <section class="grid gap-2" aria-labelledby="req-detail-usage">
          <h3 id="req-detail-usage" class="m-0 text-muted text-caption font-semibold tracking-[0.04em] uppercase">{tr('Token usage')}</h3>
          <div class="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2 max-nav:grid-cols-1">
            <div class="grid gap-[7px] rounded-[11px] border border-line border-t-2 border-t-info bg-surface p-3"><span class="text-muted text-caption">{tr('Tokens in')}</span>{#key store.detailRow.input_tokens ?? 0}<strong class="req-number text-info! font-mono! text-[17px] tabular-nums">{formatCount(store.detailRow.input_tokens ?? 0, locale)}</strong>{/key}</div>
            <div class="grid gap-[7px] rounded-[11px] border border-line border-t-2 border-t-violet bg-surface p-3"><span class="text-muted text-caption">{tr('Tokens out')}</span>{#key store.detailRow.output_tokens ?? 0}<strong class="req-number text-violet! font-mono! text-[17px] tabular-nums">{formatCount(store.detailRow.output_tokens ?? 0, locale)}</strong>{/key}</div>
            <div class="grid gap-[7px] rounded-[11px] border border-line border-t-2 border-t-chart-good bg-surface p-3"><span class="text-muted text-caption">{tr('Cache read')}</span>{#key store.detailRow.cached_tokens ?? store.detailRow.cache_input_tokens ?? 0}<strong class="req-number text-chart-good! font-mono! text-[17px] tabular-nums">{formatCount(store.detailRow.cached_tokens ?? store.detailRow.cache_input_tokens ?? 0, locale)}</strong>{/key}</div>
          </div>
        </section>

        <section class="grid gap-2" aria-labelledby="req-detail-info">
          <h3 id="req-detail-info" class="m-0 text-muted text-caption font-semibold tracking-[0.04em] uppercase">{tr('Request info')}</h3>
          <dl class="m-0 grid grid-cols-2 gap-x-4 gap-y-0 border-t border-line max-nav:grid-cols-1">
            <div class="min-w-0 border-b border-line py-2.5"><dt class="text-muted text-caption">{tr('Route alias')}</dt><dd class="mt-1 mb-0 text-ink text-meta font-medium [overflow-wrap:anywhere]">{store.detailRow.route_alias || '—'}</dd></div>
            <div class="min-w-0 border-b border-line py-2.5"><dt class="text-muted text-caption">{tr('Provider')}</dt><dd class="mt-1 mb-0 text-ink text-meta font-medium [overflow-wrap:anywhere]">{providerLabel(store.detailRow)}</dd></div>
            <div class="min-w-0 border-b border-line py-2.5"><dt class="text-muted text-caption">{tr('API key')}</dt><dd class="mt-1 mb-0 text-ink text-meta font-medium [overflow-wrap:anywhere]">{store.detailRow.api_key_name || '—'}</dd></div>
            <div class="min-w-0 border-b border-line py-2.5"><dt class="text-muted text-caption">{tr('Cost')}</dt><dd class="mt-1 mb-0 text-ink text-meta font-medium [overflow-wrap:anywhere]">{formatCostMicroUsd(store.detailRow.cost_micro_usd) || '—'}</dd></div>
            <div class="min-w-0 border-b border-line py-2.5"><dt class="text-muted text-caption">{tr('Time')}</dt><dd class="mt-1 mb-0 text-ink text-meta font-medium [overflow-wrap:anywhere]">{timeLabel(store.detailRow)}{store.detailRow.created_at ? ` · ${new Date(store.detailRow.created_at).toLocaleString(locale)}` : ''}</dd></div>
            <div class="min-w-0 border-b border-line py-2.5"><dt class="text-muted text-caption">{tr('Protocols')}</dt><dd class="mt-1 mb-0 text-ink text-meta font-medium [overflow-wrap:anywhere]">{store.detailRow.client_protocol || '—'} → {store.detailRow.upstream_protocol || '—'}</dd></div>
          </dl>
        </section>
        {#if store.detailRow.error}<div class="req-error-note" role="alert">{store.detailRow.error}</div>{/if}
        {#if store.detailRow.request_id}<p class="form-note m-0 [overflow-wrap:anywhere]">{tr('Request ID')}: <code class="text-ink text-caption">{store.detailRow.request_id}</code></p>{/if}
      </div>
    {/if}
    <div class="modal-actions">
      <Button class="page-action" type="button" data-close-modal>{tr('Close')}</Button>
    </div>
  </Dialog>

