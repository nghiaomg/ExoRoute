<script lang="ts">
  import Button from '../../components/ui/Button.svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import StatsCard from '../../components/ui/StatsCard.svelte';
  import Input from '../../components/ui/Input.svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCompactTokenTotal, formatCostMicroUsd } from '../../lib/format';
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { DashboardPage } from '../../lib/navigation';
  import OverviewOpsBar from './OverviewOpsBar.svelte';
  import OverviewNotice from './OverviewNotice.svelte';
  import OverviewHealth from './OverviewHealth.svelte';
  import OverviewTrendChart from './OverviewTrendChart.svelte';
  import OverviewCharts from './OverviewCharts.svelte';
  import OverviewRequests from './OverviewRequests.svelte';
  import OverviewTopModels from './OverviewTopModels.svelte';
  import OverviewQuickstart from './OverviewQuickstart.svelte';
  import { createOverviewStore } from './overview.store.svelte';

  interface Props { tr: Translate; locale: Locale; onNavigate: (page: DashboardPage) => void; onConnectionChange: (state: 'idle' | 'loading' | 'loaded' | 'error') => void; onProviderCountChange: (count: number) => void; onGatewayAddressChange: (host: unknown, port: unknown) => void }
  let { tr, locale, onNavigate, onConnectionChange, onProviderCountChange, onGatewayAddressChange }: Props = $props();
  const store = createOverviewStore(() => tr, () => locale, (next) => onConnectionChange(next), (count) => onProviderCountChange(count), (host, port) => onGatewayAddressChange(host, port));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  const p95Label = $derived(store.stats?.latency.p95_ms == null ? '—' : `${formatCount(Math.round(store.stats.latency.p95_ms), locale)} ms`);
</script>
<div class="page-heading">
  <div class="heading-copy"><h1>{tr('Overview')}</h1><p>{tr('A clear view of your gateway, at a glance.')}</p></div>
  <div class="heading-actions">
    <Button class="action-button primary" type="button" onclick={() => (store.keyOpen = true)}><span class="button-icon"><svg class="icon"><use href="#i-plus" /></svg></span><span class="button-label">{tr('New API key')}</span></Button>
    <Button class="action-button import-button" type="button" onclick={() => onNavigate('requests')}><span class="button-icon"><svg class="icon"><use href="#i-import" /></svg></span><span class="button-label">{tr('View requests')}</span></Button>
  </div>
</div>
<OverviewOpsBar {tr} {locale} opsState={{ endpoint: store.endpoint, range: store.range, live: store.live, loading: store.loading || store.refreshing, updatedAt: store.updatedAt }} actions={{ onRangeChange: store.changeRange, onRefresh: () => void store.load(true), onLiveChange: store.setLive }} />
{#if store.errorMessage}
  <section class="course-card surface" aria-label={tr('Load error')}><div class="card-title-row"><h2>{tr('Could not load overview')}</h2></div><p class="card-subtitle">{store.errorMessage}</p><div class="modal-actions"><Button class="page-action primary" type="button" onclick={() => void store.load()}>{tr('Retry')}</Button></div></section>
{:else if store.loading || !store.overview || !store.stats}
  <section class="overview-kpis" aria-label={tr('Loading')}>{#each Array(8) as _, i (i)}<StatsCard skeleton />{/each}</section>
{:else}
  {#if store.partial && !store.noticeDismissed}<OverviewNotice {tr} message={store.noticeMessage} onRefresh={() => void store.load(true)} onDismiss={() => (store.noticeDismissed = true)} />{/if}
  {#if (store.overview.provider_count === 0 || store.overview.combo_count === 0 || store.overview.request_count === 0) && !store.quickstartDismissed}
    <OverviewQuickstart {tr} providers={store.overview.provider_count} combos={store.overview.combo_count} requests={store.overview.request_count} endpoint={store.endpoint} {onNavigate} onDismiss={() => (store.quickstartDismissed = true)} />
  {/if}
  <section class="overview-kpis core-kpis" aria-label={tr('Gateway overview')}>
    <article class="core-kpi">
      <h2>{tr('Requests')}</h2>
      <strong class="numeric tabular-nums">{formatCount(store.stats.total_requests, locale)}</strong>
      <span class="core-sub tabular-nums">{store.rangeSubtitle}</span>
    </article>
    <article class="core-kpi">
      <h2>{tr('Success Rate')}</h2>
      <strong class="numeric tabular-nums" class:good={store.successRate != null && store.successRate >= 95} class:bad={store.successRate != null && store.successRate < 95}>{store.successRate === null ? '—' : store.successRate + '%'}</strong>
      <span class="core-sub tabular-nums">{formatCount(store.stats.failures, locale)} {tr('Failed requests')}</span>
    </article>
    <article class="core-kpi">
      <h2>{tr('Token Volume & Cache')}</h2>
      <strong class="numeric tabular-nums">{formatCompactTokenTotal(store.stats.input_tokens + store.stats.output_tokens, locale)}</strong>
      <span class="core-sub tabular-nums">{tr('Input / Output / Cached')} · {Math.round(store.stats.cache_ratio * 10) / 10}% {tr('Cache hit rate')}</span>
    </article>
    <article class="core-kpi">
      <h2>{tr('Spend')}</h2>
      <strong class="numeric tabular-nums">{store.stats.cost.cost_micro_usd == null ? tr('Cost not fully reported') : formatCostMicroUsd(store.stats.cost.cost_micro_usd, locale)}</strong>
      <span class="core-sub tabular-nums">{#if store.stats.cost.cost_micro_usd == null}{tr('Reported so far')}: {formatCostMicroUsd(store.stats.cost.cost_reported_micro_usd, locale)}{:else}{tr('Total cost')}{/if}</span>
    </article>
    <article class="core-kpi" class:warning={store.latencyWarning}>
      <h2>{tr('Gateway latency')}</h2>
      <strong class="numeric tabular-nums">{store.stats.latency.p95_ms == null ? '—' : p95Label} <small>{tr('p95')}</small></strong>
      <span class="core-sub tabular-nums">{tr('Average {value}', { value: formatCount(Math.round(store.stats.average_latency_ms), locale) })} ms · {tr('{count} active providers', { count: store.overview.provider_count })} · {store.overview.combo_count} {tr('Combos')} · {formatCount(store.proxyCount, locale)} {tr('Proxies')}</span>
    </article>
  </section>
  <OverviewHealth {tr} health={store.health} combos={store.combosRollup} models={store.modelsRollup} {onNavigate} />
  <div class="overview-chart-stack"><OverviewTrendChart {tr} {locale} stats={store.stats} /><OverviewCharts {tr} {locale} stats={store.stats} health={store.health} /></div>
  <div class="overview-panels"><OverviewRequests {tr} {locale} requests={store.recent} totalRequests={store.stats.total_requests} {onNavigate} /><OverviewTopModels {tr} {locale} stats={store.stats} {onNavigate} /></div>
{/if}
<Dialog copy={{ title: tr('New API key'), kicker: '', closeLabel: tr('Close dialog') }} 
  bind:open={store.keyOpen}
 
 
 
  actions={{ onClose: () => { store.keyName = ''; store.keyModels = 'all'; store.keySecret = ''; store.keyWarning = ''; } }}
>
  <form onsubmit={(e) => { e.preventDefault(); if (store.keySecret) store.keyOpen = false; else void store.createKey(); }}>
    <p class="modal-description">{tr('Create a client key for the gateway. The secret is shown once.')}</p>
    {#if store.keySecret}
      <div class="grid gap-[8px] rounded-[12px] border border-db-accent-line bg-db-accent-tint px-[15px] py-[13px]"><strong class="text-accent-deep text-label">{tr('Your new key')}</strong><p class="m-0 text-muted text-meta">{tr('Copy it now — it will not be shown again.')}{store.keyWarning ? ' ' + store.keyWarning : ''}</p><div class="mt-[4px] flex items-center gap-[10px]"><code class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap rounded-[9px] border border-db-accent-line bg-surface px-[12px] py-[9px] text-ink text-meta">{store.keySecret}</code><Button class="page-action" type="button" onclick={store.copyKey}><svg class="icon w-[14px] h-[14px]"><use href="#i-copy" /></svg> {tr('Copy')}</Button></div></div>
      <div class="modal-actions"><Button class="page-action primary" type="submit">{tr('Done')}</Button></div>
    {:else}
      <div class="modal-fields">
        <label class="field">{tr('Key name')}<Input bind:value={store.keyName} type="text" required placeholder={tr('e.g. mobile-app')} /></label>
        <label class="field">{tr('Allowed model')}<SelectOptions value={store.keyModels} items={[{ label: tr('All models'), value: 'all' }, ...store.keyModelOptions.map((model) => ({ label: model, value: model }))]} onValueChange={(value) => (store.keyModels = value)} display={{ ariaLabel: tr('Allowed model') }} /></label>
        <p class="form-note">{tr('Budget and expiry limits are managed on the API keys page.')}</p>
      </div>
      <div class="modal-actions"><Button class="page-action" type="button" data-close-modal onclick={() => (store.keyOpen = false)}>{tr('Cancel')}</Button><Button class="page-action primary" type="submit" disabled={store.keyBusy || !store.keyName.trim()}>{store.keyBusy ? tr('Creating…') : tr('Create key')}</Button></div>
    {/if}
  </form>
</Dialog>
