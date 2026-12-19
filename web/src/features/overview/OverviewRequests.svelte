<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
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
  const rowKey = (request: RequestLog, index: number): string => `${request.id ?? request.request_id ?? ''}:${request.created_at}:${index}`;
  const statusText = (r: RequestLog) => r.status ? String(r.status) : '…';
  const outcome = (r: RequestLog) => r.status != null && r.status >= 200 && r.status < 300 ? 'ok' : 'fail';
  const latency = (r: RequestLog) => r.duration_ms == null ? '—' : r.duration_ms >= 1000 ? (r.duration_ms / 1000).toFixed(2) + ' s' : formatCount(r.duration_ms, locale) + ' ms';
</script>

<section class="panel">
  <div class="sec-head"><div><h2>{tr('Recent requests')}</h2><p>{tr('Latest gateway traffic.')}</p></div><button class="text-link" type="button" onclick={() => onNavigate('requests')}>{tr('View all')}</button></div>
  <div class="filters">
    <div class="seg" role="group" aria-label={tr('Filter by status')}>{#each [{ key: 'all', label: tr('All') }, { key: 'success', label: tr('Success') }, { key: 'errors', label: tr('Errors') }] as pill (pill.key)}<button type="button" aria-pressed={status === pill.key} onclick={() => (status = pill.key as RequestFilter)}>{pill.label}</button>{/each}</div>
    <input class="input field--inline" type="search" bind:value={query} aria-label={tr('Filter by model')} placeholder={tr('Filter by model')} />
  </div>
  <div class="table-wrap"><table><thead><tr><th scope="col">{tr('Status')}</th><th scope="col">{tr('Model')}</th><th scope="col">{tr('Combo')}</th><th scope="col" class="num">{tr('Tokens')}</th><th scope="col" class="num">{tr('Latency')}</th><th scope="col">{tr('Cache')}</th></tr></thead><tbody>
    {#each visible as request, index (rowKey(request, index))}
      <tr data-clickable onclick={() => (selected = request)} tabindex="0">
        <td><span class="code code--{outcome(request)}">{statusText(request)}</span></td>
        <td class="mono">{request.model}</td>
        <td class="mono">{request.route_alias ?? '—'}</td>
        <td class="num">{formatTokenCount(request.input_tokens, locale)} / {formatTokenCount(request.output_tokens, locale)}</td>
        <td class="num">{latency(request)}</td>
        <td>{(request.cached_tokens ?? 0) > 0 ? tr('Cache hit') : '—'}</td>
      </tr>
    {:else}<tr><td colspan="6" class="empty">{totalRequests === 0 ? tr('No requests recorded yet') : tr('No requests match your filter')}</td></tr>{/each}
  </tbody></table></div>
</section>

<dialog class="modal modal--drawer" open={selected !== null} onclose={() => (selected = null)}>
  <div class="modal-head"><div><h2>{tr('Request details')}</h2><p>{selected?.model ?? '—'}</p></div></div>
  {#if selected}<div class="modal-body"><dl class="metrics"><div class="metric"><dt>{tr('Status')}</dt><dd>{statusText(selected)}</dd></div><div class="metric"><dt>{tr('Duration')}</dt><dd>{latency(selected)}</dd></div><div class="metric"><dt>{tr('Cached tokens')}</dt><dd>{formatCount(selected.cached_tokens ?? 0, locale)}</dd></div></dl>{#if selected.error}<div class="banner banner--fail" role="alert">{selected.error}</div>{/if}</div>{/if}
  <div class="modal-actions"><button class="btn" type="button" onclick={() => (selected = null)}>{tr('Close')}</button></div>
</dialog>
