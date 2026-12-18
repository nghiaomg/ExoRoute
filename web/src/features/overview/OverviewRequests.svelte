<script lang="ts">
  import Dialog from '../../components/ui/Dialog.svelte';
  import Button from '../../components/ui/Button.svelte';
  import Input from '../../components/ui/Input.svelte';
  import { formatCount, formatDate, formatTokenCount } from '../../lib/format';
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { DashboardPage } from '../../lib/navigation';
  import type { RequestLog } from '../../lib/types';
  import { filterRequests, type RequestFilter } from './overview.data';
  interface Props { tr: Translate; locale: Locale; requests: RequestLog[]; totalRequests?: number; onNavigate: (page: DashboardPage) => void }
  let { tr, locale, requests, totalRequests = requests.length, onNavigate }: Props = $props();
  let status = $state<RequestFilter>('all');
  let query = $state('');
  let selected = $state<RequestLog | null>(null);
  const visible = $derived(filterRequests(requests, status, query));
  /** Unique per rendered row even if several logs omit ids and share created_at. */
  const rowKey = (request: RequestLog, index: number): string =>
    `${request.id ?? request.request_id ?? ''}:${request.created_at}:${index}`;
  const statusText = (r: RequestLog) => r.status ? String(r.status) : '…';
  const outcome = (r: RequestLog) => r.status != null && r.status >= 200 && r.status < 300 ? 'complete' : 'error';
  const isCached = (r: RequestLog) => (r.cached_tokens ?? 0) > 0;
  const latency = (r: RequestLog) => {
    if (r.duration_ms == null) return '—';
    if (r.duration_ms >= 1000) return (r.duration_ms / 1000).toFixed(2) + ' s';
    return formatCount(r.duration_ms, locale) + ' ms';
  };
</script>
<section class="recent-card overview-card" data-accent="blue" aria-label={tr('Recent Requests')}>
  <div class="card-title-row"><h2>{tr('Recent Requests')}</h2><Button class="mini-add view-all" type="button" onclick={() => onNavigate('requests')}>{tr('View all')}</Button></div>
  <div class="recent-filters" role="group" aria-label={tr('Filter by status')}>
    {#each [{ key: 'all', label: tr('All') }, { key: 'success', label: tr('Success') }, { key: 'errors', label: tr('Errors') }] as pill (pill.key)}
      <button type="button" class="filter-tab" class:active={status === pill.key} onclick={() => (status = pill.key as RequestFilter)}>{pill.label}</button>
    {/each}
    <Input type="search" class="filter-input" bind:value={query} ariaLabel={tr('Filter by model')} placeholder={tr('Filter by model')} />
  </div>
  <div class="recent-list" aria-live="polite">
    {#if !visible.length}<p class="card-subtitle">{totalRequests === 0 ? tr('No requests recorded yet') : tr('No requests match your filter')}</p>{/if}
    {#each visible as request, index (rowKey(request, index))}
      <button type="button" class="recent-row" onclick={() => (selected = request)} aria-label={`${tr('Inspect request')}: ${request.model}, ${statusText(request)}, ${formatTokenCount(request.input_tokens, locale)} / ${formatTokenCount(request.output_tokens, locale)} ${tr('Tokens')}, ${latency(request)}`}>
        <span class="status status-badge tabular-nums {outcome(request)}">{statusText(request)}</span>
        <span class="recent-main"><strong>{request.model}</strong><span>{request.provider_id ?? '—'}{request.route_alias ? ' · ' + request.route_alias : ''}</span></span>
        <span class="cache-cell">{#if isCached(request)}<span class="cache-badge">{tr('Cache hit')}</span>{/if}</span>
        <span class="token-cell tabular-nums" title={tr('Tokens')}>{formatTokenCount(request.input_tokens, locale)} / {formatTokenCount(request.output_tokens, locale)}</span>
        <span class="latency-cell tabular-nums">{latency(request)}</span>
      </button>
    {/each}
  </div>
</section>
<Dialog copy={{ title: tr('Request details'), closeLabel: tr('Close') }}  open={selected !== null} variant='drawer' class="request-drawer-card" actions={{ onClose: () => (selected = null) }}>
  {#if selected}
    <dl class="request-drawer-fields">
      <div><dt>{tr('Status')}</dt><dd class="tabular-nums">{statusText(selected)}</dd></div>
      <div><dt>{tr('Time')}</dt><dd>{formatDate(selected.created_at, locale)}</dd></div>
      <div><dt>{tr('Duration')}</dt><dd class="tabular-nums">{latency(selected)}</dd></div>
      <div><dt>{tr('Model')}</dt><dd>{selected.model}</dd></div>
      <div><dt>{tr('Provider')}</dt><dd>{selected.provider_id ?? '—'}</dd></div>
      <div><dt>{tr('Combo alias')}</dt><dd>{selected.route_alias ?? '—'}</dd></div>
      <div><dt>{tr('Client protocol')}</dt><dd>{selected.client_protocol ?? '—'}</dd></div>
      <div><dt>{tr('Upstream protocol')}</dt><dd>{selected.upstream_protocol ?? '—'}</dd></div>
      <div><dt>{tr('Input tokens')}</dt><dd class="tabular-nums">{formatCount(selected.input_tokens, locale)}</dd></div>
      <div><dt>{tr('Output tokens')}</dt><dd class="tabular-nums">{formatCount(selected.output_tokens, locale)}</dd></div>
      <div><dt>{tr('Cached tokens')}</dt><dd class="tabular-nums">{formatCount(selected.cached_tokens, locale)}</dd></div>
      <div><dt>{tr('Cost')}</dt><dd class="tabular-nums">{selected.cost_micro_usd == null ? '—' : '$' + (selected.cost_micro_usd / 1e6).toFixed(6)}</dd></div>
      <div><dt>{tr('Request ID')}</dt><dd>{selected.request_id ?? selected.id ?? '—'}</dd></div>
    </dl>
    {#if selected.error}<section class="request-drawer-error"><h3>{tr('Error')}</h3><p>{selected.error}</p></section>{/if}
  {/if}
</Dialog>

<style>
  .recent-row {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr) auto 116px 72px;
    align-items: center;
    gap: 8px;
    width: 100%;
    text-align: start;
    border: 1px solid transparent;
    border-radius: var(--radius-md, 8px);
    padding: 6px 6px;
    background: transparent;
    color: var(--ink);
    cursor: pointer;
  }
  .recent-row:hover {
    background: var(--surface-sunken);
    border-color: var(--line);
  }
  .status-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 24px;
    border-radius: var(--radius-sm, 6px);
    font-variant-numeric: tabular-nums;
    border: 1px solid var(--line);
  }
  .status-badge.complete {
    color: var(--chart-good);
    border-color: color-mix(in srgb, var(--chart-good) 40%, var(--line));
    background: color-mix(in srgb, var(--chart-good) 8%, var(--surface));
  }
  .status-badge.error {
    color: var(--chart-critical);
    border-color: color-mix(in srgb, var(--chart-critical) 40%, var(--line));
    background: color-mix(in srgb, var(--chart-critical) 8%, var(--surface));
  }
  .cache-cell {
    display: flex;
    align-items: center;
    justify-content: flex-end;
  }
  .cache-badge {
    padding: 2px 4px;
    border-radius: var(--radius-md, 8px);
    background: color-mix(in srgb, var(--mint) 14%, var(--surface));
    color: var(--chart-good);
    white-space: nowrap;
  }
  .token-cell {
    text-align: end;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .latency-cell {
    text-align: end;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .view-all,
  .filter-tab {
    border-radius: var(--radius-md, 8px);
    height: 32px;
  }
  .filter-input {
    border-radius: var(--radius-md, 8px);
    height: 32px;
  }
  .recent-filters {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
    margin: 8px 0;
  }
  .recent-filters .filter-tab {
    border: 1px solid var(--line);
    background: var(--surface-sunken);
    color: var(--muted);
    padding: 4px 8px;
    font-size: var(--text-2xs);
    cursor: pointer;
  }
  .recent-filters .filter-tab.active {
    color: var(--accent-text);
    border-color: var(--accent-text);
    background: color-mix(in srgb, var(--accent) 10%, var(--surface));
  }
  .filter-input {
    flex: 1;
    min-width: 120px;
    border: 1px solid var(--line);
    padding: 4px 8px;
    background: var(--surface-sunken);
    color: var(--ink);
    font-size: var(--text-2xs);
  }
</style>
