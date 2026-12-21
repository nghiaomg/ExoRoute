<script lang="ts">
  import { ChevronRight } from '@lucide/svelte';
  import MobileRecordList from '../../components/ui/MobileRecordList.svelte';
  import { formatCostMicroUsd, formatCount, parseUtcTimestamp, requestDurationMs, type Translate } from '../../lib/format';
  import { getIntlLocale, type Locale } from '../../lib/i18n';
  import { modelLogoSrc } from '../../lib/model-logo';
  import { providerLogo } from '../../lib/provider-logo';
  import { isLiveRequest } from '../../lib/types';
  import type { Provider, RequestLog, RequestLiveRow } from '../../lib/types';
  import { modelLogoSrc as subqModelLogo } from './model-logo-source';
  import { requestIdentity } from './request.state';
  import { REQUEST_COLUMNS, type RequestColumn, type RequestColumnLayout } from './request.visibility';

  type Row = RequestLog | RequestLiveRow;
  let { tr, locale, rows, providers, layout, liveClock, onOpen }: {
    tr: Translate; locale: Locale; rows: Row[]; providers: Provider[];
    layout: RequestColumnLayout; liveClock: number; onOpen: (row: Row) => void;
  } = $props();
  const columns = $derived(layout.order.filter((column) => !layout.hidden[column]));
  const minimumWidth = $derived(240 + columns.reduce((width, column) => width + REQUEST_COLUMNS[column].width, 0));
  let scrollRegion = $state<HTMLDivElement>();
  let tableWidth = $state(0);
  let viewportHeight = $state(0);
  let tableHeight = $state(0);
  const canScroll = $derived(tableWidth > 0 && tableWidth < minimumWidth);
  const providersById = $derived(new Map(providers.map((p) => [p.id, {
    name: p.name, logo: providerLogo(p.logo_url, p.adapter_id, p.id, p.name),
  }])));
  const timeFormatter = $derived(new Intl.DateTimeFormat(getIntlLocale(locale), { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  const dateFormatter = $derived(new Intl.DateTimeFormat(getIntlLocale(locale), { dateStyle: 'medium' }));
  const secondsFormatter = $derived(new Intl.NumberFormat(getIntlLocale(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

  $effect(() => {
    if (!scrollRegion) return;
    if (canScroll || tableHeight > viewportHeight) scrollRegion.tabIndex = 0;
    else scrollRegion.removeAttribute('tabindex');
  });

  function rowKey(row: Row, index: number): string {
    return isLiveRequest(row) ? row.live_id : `${requestIdentity(row)}:${index}`;
  }

  function statusClass(row: Row): string {
    if (isLiveRequest(row)) return 'badge--warn';
    const status = row.status ?? 0;
    if (!status) return '';
    if (status >= 200 && status < 300) return 'badge--ok';
    if (status >= 400 && status < 500) return 'badge--warn';
    return 'badge--fail';
  }

  function durationLabel(row: Row): string {
    const ms = requestDurationMs(row, liveClock);
    if (ms === null) return '—';
    return ms >= 1000 ? `${secondsFormatter.format(ms / 1000)} s` : `${formatCount(ms, locale)} ms`;
  }
</script>

{#snippet model(row: Row, desktop: boolean)}
  {@const modelName = row.model.slice(row.model.lastIndexOf('/') + 1)}
  {@const logo = modelLogoSrc(modelName) ?? subqModelLogo(row.model) ?? modelLogoSrc(row.model)}
  {@const proxy = row.proxy_name?.trim() || row.proxy_id?.trim()}
  <span class="req-model">
    {#if logo}<img class="req-model-logo" src={logo} alt="" loading="lazy" referrerpolicy="no-referrer" />{/if}
    <span class="req-model-text">
      {#if desktop}
        <button type="button" class="req-model-link" title={tr('Request details')} onclick={(event) => { event.stopPropagation(); onOpen(row); }}>
          <strong title={row.model}>{row.model}</strong><ChevronRight size={14} aria-hidden="true" />
        </button>
      {:else}
        <strong>{row.model}</strong>
      {/if}
      {#if row.request_id}<small class="req-id" title={row.request_id}>{row.request_id}</small>{/if}
      {#if (row.route_alias && row.route_alias !== row.model && !layout.hidden.combo) || proxy || row.reasoning_effort}
        <span class="req-model-tags">
          {#if row.route_alias && row.route_alias !== row.model && !layout.hidden.combo}<span class="chip" title={row.route_alias}>{row.route_alias}</span>{/if}
          {#if row.reasoning_effort}<span class="chip" title={row.reasoning_effort}>{row.reasoning_effort}</span>{/if}
          {#if proxy}<span class="chip" title={proxy}>{proxy}</span>{/if}
        </span>
      {/if}
    </span>
  </span>
{/snippet}

{#snippet cell(column: RequestColumn, row: Row)}
  {#if column === 'time'}
    {@const date = parseUtcTimestamp(row.created_at)}
    {#if Number.isFinite(date.getTime())}
      <time class="req-time" datetime={date.toISOString()}>
        <span class="mono">{isLiveRequest(row) ? tr('now') : timeFormatter.format(date)}</span>
        <small>{dateFormatter.format(date)}</small>
      </time>
    {:else}—{/if}
  {:else if column === 'status'}
    <span class="status-code badge {statusClass(row)}">{isLiveRequest(row) ? tr('LIVE') : row.status || '—'}</span>
  {:else if column === 'provider'}
    {@const provider = row.provider_id ? providersById.get(row.provider_id) : undefined}
    {@const label = provider?.name || row.provider_id || '—'}
    <span class="req-provider">
      {#if provider?.logo}<img class="req-provider-logo" src={provider.logo} alt="" loading="lazy" referrerpolicy="no-referrer" />{/if}
      <span class="req-truncate" title={label}>{label}</span>
    </span>
  {:else if column === 'key'}
    <span class="req-truncate" title={row.api_key_name ?? undefined}>{row.api_key_name || '—'}</span>
  {:else if column === 'latency'}
    {durationLabel(row)}
  {:else if column === 'tokens'}
    <span class="req-token-values">
      <span><small>{tr('Input')}</small><strong>{formatCount(row.input_tokens, locale)}</strong></span>
      <span><small>{tr('Output')}</small><strong>{formatCount(row.output_tokens, locale)}</strong></span>
      {#if (row.cached_tokens ?? 0) > 0}<span><small>{tr('Cache')}</small><strong>{formatCount(row.cached_tokens, locale)}</strong></span>{/if}
    </span>
  {:else}
    {formatCostMicroUsd(row.cost_micro_usd) || '—'}
  {/if}
{/snippet}

{#snippet mobileCard(row: Row)}
  {@render model(row, false)}
  {#if columns.length}
    <span class="req-mobile-fields">
      {#each columns as column (column)}
        <span class="req-mobile-field"><small>{tr(REQUEST_COLUMNS[column].label)}</small><span>{@render cell(column, row)}</span></span>
      {/each}
    </span>
  {/if}
{/snippet}

{#if canScroll}<p class="req-scroll-hint max-[720px]:hidden">{tr('Swipe horizontally to see more columns')}</p>{/if}
<div class="table-wrap req-table-wrap max-[720px]:hidden" role="region"
  bind:this={scrollRegion}
  bind:clientWidth={tableWidth} bind:clientHeight={viewportHeight}
  aria-label={tr(canScroll ? 'Requests table, scroll horizontally' : 'Requests')}>
  <table class="req-table" bind:clientHeight={tableHeight} style:min-width={`${minimumWidth}px`}>
    <colgroup><col style:width="240px" />{#each columns as column (column)}<col style:width={`${REQUEST_COLUMNS[column].width}px`} />{/each}</colgroup>
    <thead><tr>
      <th class="req-pinned" scope="col">{tr('Model')}</th>
      {#each columns as column (column)}<th scope="col" class:num={REQUEST_COLUMNS[column].numeric}>{tr(REQUEST_COLUMNS[column].label)}</th>{/each}
    </tr></thead>
    <tbody>
      {#each rows as row, index (rowKey(row, index))}
        <tr data-clickable onclick={() => onOpen(row)}>
          <th class="req-pinned" scope="row">{@render model(row, true)}</th>
          {#each columns as column (column)}<td class:num={REQUEST_COLUMNS[column].numeric}>{@render cell(column, row)}</td>{/each}
        </tr>
      {:else}
        <tr><td colspan={columns.length + 1} class="empty empty-state">{tr('No requests match the current filters.')}</td></tr>
      {/each}
    </tbody>
  </table>
</div>
<div class="req-mobile-list min-[721px]:hidden">
  <MobileRecordList items={rows} itemKey={rowKey} label={tr('Requests')} {onOpen} emptyText={tr('No requests match the current filters.')} content={mobileCard} />
</div>
