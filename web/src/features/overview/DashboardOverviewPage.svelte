<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCompactTokenTotal, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { DashboardPage } from '../../lib/navigation';
  import { trendPoints } from './overview.data';
  import { createOverviewStore } from './overview.store.svelte';

  interface Props { tr: Translate; locale: Locale; onNavigate: (page: DashboardPage) => void; onConnectionChange: (state: 'idle' | 'loading' | 'loaded' | 'error') => void; onProviderCountChange: (count: number) => void; onGatewayAddressChange: (host: unknown, port: unknown) => void }
  let { tr, locale, onNavigate, onConnectionChange, onProviderCountChange, onGatewayAddressChange }: Props = $props();
  const store = createOverviewStore(() => tr, () => locale, (next) => onConnectionChange(next), (count) => onProviderCountChange(count), (host, port) => onGatewayAddressChange(host, port));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  const ranges = ['1H', '24H', '7D', '30D', '90D', 'CUSTOM'] as const;
</script>

<div class="page-head">
  <div><h1>{tr('Overview')}</h1><p class="lede">{tr('A clear view of your gateway, at a glance.')}</p></div>
  <div class="actions">
    <button class="btn" type="button" onclick={() => onNavigate('requests')}>{tr('View requests')}</button>
    <button class="btn btn--solid" type="button" onclick={() => (store.keyOpen = true)}>{tr('New API key')}</button>
  </div>
</div>

{#if store.errorMessage}
  <div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{tr('Could not load overview')}</strong><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onclick={() => void store.load()}>{tr('Retry')}</button></div>
{:else if store.loading || !store.overview || !store.stats}
  <div class="metrics" aria-label={tr('Loading')}>{#each Array(4) as _, i (i)}<div class="metric"><dt>{tr('Loading')}</dt><dd>—</dd></div>{/each}</div>
{:else}
  {#if store.partial && !store.noticeDismissed}
    <div class="banner banner--warn" role="status"><div class="banner-body"><strong>{tr('Telemetry partially available')}</strong><p>{store.noticeMessage}</p></div><button class="btn btn--sm" type="button" onclick={() => void store.load(true)}>{tr('Retry now')}</button><button class="btn btn--sm" type="button" aria-label={tr('Dismiss')} onclick={() => (store.noticeDismissed = true)}>×</button></div>
  {/if}
  <div class="controls">
    <div class="endpoint"><span>{tr('Endpoint')}</span><code>{store.endpoint}</code><button class="btn btn--sm" type="button" onclick={store.copyKey}>{tr('Copy')}</button></div>
    <div class="period">
      <span class="stamp">{tr('Updated at')} {store.updatedAt?.toLocaleTimeString(locale) ?? '—'}</span>
      <div class="seg" role="group" aria-label={tr('Time range')}>
        {#each ranges as range (range)}<button type="button" aria-pressed={store.range === range} onclick={() => store.changeRange(range)}>{range}</button>{/each}
      </div>
    </div>
  </div>
  <dl class="metrics">
    <div class="metric"><dt>{tr('Requests')}</dt><dd>{formatCount(store.stats.total_requests, locale)}</dd><p class="sub">{store.rangeSubtitle}</p></div>
    <div class="metric"><dt>{tr('Success Rate')}</dt><dd>{store.successRate === null ? '—' : store.successRate + '%'}</dd><p class="sub">{formatCount(store.stats.failures, locale)} {tr('Failed requests')}</p></div>
    <div class="metric"><dt>{tr('Token Volume & Cache')}</dt><dd>{formatCompactTokenTotal(store.stats.input_tokens + store.stats.output_tokens + store.stats.cached_tokens, locale)}</dd><p class="sub">{Math.round(store.stats.cache_ratio * 10) / 10}% {tr('Cache hit rate')}</p></div>
    <div class="metric"><dt>{tr('Gateway latency')}</dt><dd>{formatCount(Math.round(store.stats.average_latency_ms), locale)}<small>ms</small></dd><p class="sub">{tr('{count} active providers', { count: store.overview.provider_count })}</p></div>
  </dl>
  <div class="split">
    <section class="panel">
      <div class="sec-head"><div><h2>{tr('Requests over time')}</h2><p>{tr('Requests per bucket from gateway telemetry.')}</p></div></div>
      <div class="bars" role="img" aria-label={tr('Requests over time')}>
        {#each trendPoints(store.stats, 'requests') as point, index (point.label)}<span style="--h:{Math.max(2, Math.round(point.requests / Math.max(1, ...trendPoints(store.stats, 'requests').map((p) => p.requests)) * 100))}%;--i:{index}"></span>{/each}
      </div>
      <div class="peak-note">{tr('Peak')}: {formatCount(Math.max(0, ...trendPoints(store.stats, 'requests').map((p) => p.requests)), locale)}</div>
    </section>
    <div class="stack">
      <section class="panel">
        <div class="sec-head"><div><h2>{tr('Providers')}</h2><p>{store.overview.provider_count} {tr('Providers')}</p></div><button class="text-link" type="button" onclick={() => onNavigate('providers')}>{tr('View all')}</button></div>
        <ul class="legend-list">
          <li><span class="dot is-ok"></span><span>{tr('Active')}</span><strong>{store.health?.active ?? 0}</strong></li>
          <li><span class="dot is-warn"></span><span>{tr('Degraded')}</span><strong>{store.health?.degraded ?? 0}</strong></li>
          <li><span class="dot is-off"></span><span>{tr('Disabled')}</span><strong>{store.health?.disabled ?? 0}</strong></li>
        </ul>
      </section>
      <section class="panel">
        <div class="sec-head"><div><h2>{tr('Combos')}</h2><p>{store.overview.combo_count} {tr('Combos')}</p></div></div>
        <ul class="share-list">
          {#each store.combosRollup as combo (combo.id)}<li><span class="mono">{combo.label}</span><span class="track"><i style="display:block;width:{combo.share}%;height:100%"></i></span><span class="num">{combo.share}%</span></li>{/each}
        </ul>
      </section>
    </div>
  </div>
  <section class="panel">
    <div class="sec-head"><div><h2>{tr('Top models')}</h2><p>{tr('Busiest models in the selected range.')}</p></div></div>
    <div class="table-wrap"><table><thead><tr><th scope="col">{tr('Model')}</th><th scope="col" class="num">{tr('Requests')}</th><th scope="col" class="num">{tr('Success Rate')}</th><th scope="col" class="num">{tr('Tokens')}</th></tr></thead><tbody>
      {#each store.modelsRollup as model (model.id)}<tr><td class="mono">{model.label}</td><td class="num">{formatCount(model.requests, locale)}</td><td class="num">{model.successRate}%</td><td class="num">{formatCount(model.requests, locale)}</td></tr>{/each}
    </tbody></table></div>
  </section>
  <section class="panel">
    <div class="sec-head"><div><h2>{tr('Recent requests')}</h2><p>{tr('Latest gateway traffic.')}</p></div><button class="text-link" type="button" onclick={() => onNavigate('requests')}>{tr('View all')}</button></div>
    <div class="table-wrap"><table><thead><tr><th scope="col">{tr('Status')}</th><th scope="col">{tr('Model')}</th><th scope="col">{tr('Combo')}</th><th scope="col" class="num">{tr('Latency')}</th></tr></thead><tbody>
      {#each store.recent as request, index (request.id ?? request.request_id ?? request.created_at + ':' + index)}<tr><td><span class="code {(request.status ?? 0) >= 200 && (request.status ?? 0) < 300 ? 'code--ok' : 'code--fail'}">{request.status ?? '—'}</span></td><td class="mono">{request.model}</td><td class="mono">{request.route_alias ?? '—'}</td><td class="num">{formatCount(Math.round(request.duration_ms ?? 0), locale)} ms</td></tr>{/each}
    </tbody></table></div>
  </section>
{/if}

<dialog class="modal" open={store.keyOpen} onclose={() => (store.keyOpen = false)}>
  <form onsubmit={(event) => { event.preventDefault(); if (store.keySecret) store.keyOpen = false; else void store.createKey(); }}>
    <div class="modal-head"><div><h2>{tr('New API key')}</h2><p>{tr('Create a client key for the gateway. The secret is shown once.')}</p></div></div>
    <div class="modal-body">
      {#if store.keySecret}
        <div class="banner banner--ok"><div class="banner-body"><strong>{tr('Your new key')}</strong><p>{store.keySecret}</p></div></div>
      {:else}
        <label class="field"><span>{tr('Key name')}</span><input class="input" type="text" required bind:value={store.keyName} placeholder={tr('e.g. mobile-app')} /></label>
        <label class="field"><span>{tr('Allowed model')}</span><select class="select" bind:value={store.keyModels}><option value="all">{tr('All models')}</option>{#each store.keyModelOptions as model (model)}<option value={model}>{model}</option>{/each}</select></label>
      {/if}
    </div>
    <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.keyOpen = false)}>{tr('Cancel')}</button><button class="btn btn--solid" type="submit" disabled={store.keyBusy || !store.keyName.trim()}>{store.keySecret ? tr('Done') : tr('Create key')}</button></div>
  </form>
</dialog>
