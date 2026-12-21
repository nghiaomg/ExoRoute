<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { copyText } from '../../lib/clipboard';
  import { showDashboardToast } from '../../lib/dashboard-ui';
  import { formatCount, formatCompactTokenTotal, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { DashboardPage } from '../../lib/navigation';
  import OverviewNotice from './OverviewNotice.svelte';
  import OverviewTrafficChart from './OverviewTrafficChart.svelte';
  import OverviewRequests from './OverviewRequests.svelte';
  import { RANGES, statusGroups, topModelRows } from './overview.data';
  import { createOverviewStore } from './overview.store.svelte';

  interface Props { tr: Translate; locale: Locale; onNavigate: (page: DashboardPage) => void; onConnectionChange: (state: 'idle' | 'loading' | 'loaded' | 'error') => void; onProviderCountChange: (count: number) => void; onGatewayAddressChange: (host: unknown, port: unknown) => void }
  let { tr, locale, onNavigate, onConnectionChange, onProviderCountChange, onGatewayAddressChange }: Props = $props();
  const store = createOverviewStore(() => tr, () => locale, (next) => onConnectionChange(next), (count) => onProviderCountChange(count), (host, port) => onGatewayAddressChange(host, port));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  let metric = $state<'requests' | 'tokens'>('requests');
  let from = $state('');
  let to = $state('');
  let invalidRange = $state(false);
  const trafficRange = $derived(store.range === 'CUSTOM' ? store.custom : { range: store.range });

  function applyCustom(event: SubmitEvent): void {
    event.preventDefault();
    const start = Date.parse(from) / 1000;
    const end = Date.parse(to) / 1000;
    invalidRange = !Number.isFinite(start) || !Number.isFinite(end) || start < 0
      || end > Date.now() / 1000 || end - start < 60 || end - start > 7776000;
    if (!invalidRange) store.applyCustom(start, end);
  }

  const statuses = $derived(statusGroups(store.stats));
  const health = $derived(store.health ?? { total: 0, active: 0, degraded: 0, disabled: 0, invalidKeys: 0 });
  const models = $derived(store.stats ? topModelRows(store.stats, store.recent) : []);
  const modelTotals = $derived(models.reduce((sum, row) => ({ requests: sum.requests + row.requests, tokens: sum.tokens + row.tokens }), { requests: 0, tokens: 0 }));

  async function copyEndpoint(): Promise<void> {
    try {
      if (!(await copyText(store.endpoint))) throw new Error('clipboard unavailable');
      showDashboardToast(tr('Endpoint copied'));
    } catch {
      showDashboardToast(tr('Clipboard unavailable'));
    }
  }
</script>

<div class="page-head">
  <div><h1>{tr('Overview')}</h1><p class="lede">{tr('A clear view of your gateway, at a glance.')}</p></div>
  <div class="actions">
    <button class="btn" type="button" onclick={() => onNavigate('requests')}>{tr('View requests')}</button>
    <button class="btn btn--solid" type="button" onclick={() => (store.keyOpen = true)}>{tr('New API key')}</button>
  </div>
</div>

{#if store.overview}
  <div class="controls">
    <div class="endpoint"><span>{tr('Endpoint')}</span><code>{store.endpoint}</code><button class="btn btn--sm" type="button" onclick={() => void copyEndpoint()}>{tr('Copy')}</button></div>
    <div class="period">
      <span class="stamp">{tr('Updated at')} {store.updatedAt?.toLocaleTimeString(locale) ?? '—'}</span>
      <div class="seg" role="group" aria-label={tr('Time range')}>
        {#each RANGES as { key } (key)}
          <button type="button" aria-pressed={store.range === key} onclick={() => { invalidRange = false; store.changeRange(key); }}>{key === 'CUSTOM' ? tr('Custom') : key}</button>
        {/each}
      </div>
    </div>
  </div>
  {#if store.range === 'CUSTOM'}
    <form class="overview-custom-range" onsubmit={applyCustom}>
      <label class="field"><span>{tr('Start date')}</span><input class="input" type="datetime-local" bind:value={from} required /></label>
      <label class="field"><span>{tr('End date')}</span><input class="input" type="datetime-local" bind:value={to} required /></label>
      <button class="btn btn--sm" type="submit">{tr('Apply')}</button>
    </form>
    {#if invalidRange}<p class="form-error" role="alert">{tr('Select a past range between one minute and 90 days.')}</p>{/if}
  {/if}
{/if}

{#if store.errorMessage}
  <div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{tr('Could not load overview')}</strong><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onclick={() => void store.load()}>{tr('Retry')}</button></div>
{:else if store.loading || !store.overview}
  <dl class="metrics" aria-label={tr('Loading')}>{#each Array(4) as _, i (i)}<div class="metric"><dt>{tr('Loading')}</dt><dd>—</dd></div>{/each}</dl>
{:else}
  {#if store.partial && !store.noticeDismissed}
    <OverviewNotice {tr} message={store.noticeMessage} busy={store.refreshing} onRefresh={() => void store.load(true)} onDismiss={() => (store.noticeDismissed = true)} />
  {/if}
  {#if store.stats}
    <dl class="metrics">
      <div class="metric"><dt>{tr('Requests')}</dt><dd>{formatCount(store.stats.total_requests, locale)}</dd><p class="sub">{store.rangeSubtitle}</p></div>
      <div class="metric"><dt>{tr('Success Rate')}</dt><dd>{store.successRate === null ? '—' : store.successRate + '%'}</dd><p class="sub">{formatCount(store.stats.failures, locale)} {tr('Failed requests')} · {formatCount(statuses.client, locale)} 4xx · {formatCount(statuses.server, locale)} 5xx</p></div>
      <div class="metric"><dt>{tr('Gateway latency')}</dt><dd>{formatCount(Math.round(store.stats.average_latency_ms), locale)}<small>ms</small></dd><p class="sub">{tr('{count} active providers', { count: store.overview.provider_count })}</p></div>
      <div class="metric"><dt>{tr('Tokens')}</dt><dd>{formatCompactTokenTotal(store.stats.input_tokens + store.stats.output_tokens + store.stats.cached_tokens, locale)}</dd><p class="sub">{tr('Input tokens')} {formatCompactTokenTotal(store.stats.input_tokens, locale)} · {tr('Output tokens')} {formatCompactTokenTotal(store.stats.output_tokens, locale)} · {tr('Cache')} {formatCompactTokenTotal(store.stats.cached_tokens, locale)}</p></div>
    </dl>
  {:else}
    <p class="small muted">{store.rangeSubtitle} · {tr('Unavailable')}</p>
  {/if}
  <div class="split">
    <OverviewTrafficChart {tr} {locale} providers={store.providers} revision={store.updatedAt} selection={trafficRange} bind:metric />
    <div class="stack">
      <section class="panel">
        <div class="sec-head"><div><h2>{tr('Providers')}</h2><p>{tr('{count} active providers', { count: store.overview.provider_count })}</p></div><button class="text-link" type="button" onclick={() => onNavigate('providers')}>{tr('View all')}</button></div>
        <div class="split-bar" role="img" aria-label="{health.active} {tr('Active')} · {health.degraded} {tr('Degraded')} · {health.disabled} {tr('Disabled')} · {health.invalidKeys} {tr('Invalid keys')}">
          <span class="is-ok" style="--g:{health.active}"></span>
          <span class="is-warn" style="--g:{health.degraded}"></span>
          <span class="is-off" style="--g:{health.disabled}"></span>
          <span class="is-fail" style="--g:{health.invalidKeys}"></span>
        </div>
        <ul class="legend-list">
          <li><span class="dot is-ok"></span><span>{tr('Active')}</span><strong>{health.active}</strong></li>
          <li><span class="dot is-warn"></span><span>{tr('Degraded')}</span><strong>{health.degraded}</strong></li>
          <li><span class="dot is-off"></span><span>{tr('Disabled')}</span><strong>{health.disabled}</strong></li>
          <li><span class="dot is-fail"></span><span>{tr('Invalid keys')}</span><strong>{health.invalidKeys}</strong></li>
        </ul>
      </section>
      {#if store.stats}
        <section class="panel">
          <div class="sec-head"><div><h2>{tr('Combos')}</h2><p>{store.overview.combo_count} {tr('Combos')}</p></div><button class="text-link" type="button" onclick={() => onNavigate('combos')}>{tr('View all')}</button></div>
          <ul class="share-list">
            {#each store.combosRollup as combo (combo.id)}<li><span class="mono">{combo.label}</span><span class="track"><i style="display:block;width:{combo.share}%;height:100%"></i></span><span class="num">{combo.share}%</span></li>{/each}
          </ul>
        </section>
      {/if}
    </div>
  </div>
  {#if store.stats}
    <section class="panel">
      <div class="sec-head"><div><h2>{tr('Top models')}</h2><p>{tr('Busiest models in the selected range.')}</p></div></div>
      <div class="table-wrap"><table><thead><tr><th scope="col">{tr('Model')}</th><th scope="col">{tr('Provider')}</th><th scope="col" class="num">{tr('Requests')}</th><th scope="col" class="num">{tr('Success Rate')}</th><th scope="col" class="num">{tr('Tokens')}</th><th scope="col" class="num">{tr('Average latency')}</th></tr></thead><tbody>
        {#each models as model (model.key)}<tr><td class="mono">{model.model}</td><td>{model.provider}</td><td class="num">{formatCount(model.requests, locale)}</td><td class="num">{model.successRate}%</td><td class="num">{formatCompactTokenTotal(model.tokens, locale)}</td><td class="num">{model.latencyMs === null ? '—' : `${formatCount(model.latencyMs, locale)} ms`}</td></tr>{/each}
      </tbody><tfoot><tr><th scope="row">{tr('Total Requests')}</th><td></td><td class="num">{formatCount(modelTotals.requests, locale)}</td><td></td><td class="num">{formatCompactTokenTotal(modelTotals.tokens, locale)}</td><td></td></tr></tfoot></table></div>
    </section>
    <OverviewRequests {tr} {locale} requests={store.recent} totalRequests={store.stats.total_requests} {onNavigate} />
  {/if}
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

<style>
  .overview-custom-range { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; }
</style>
