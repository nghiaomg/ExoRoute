<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { Search, RefreshCw } from '@lucide/svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { createQuotaStore, type ConnectionState } from './quota.store.svelte';

  interface Props { tr: Translate; locale: Locale; onConnectionChange: (state: ConnectionState) => void }
  let { tr, locale, onConnectionChange }: Props = $props();
  const store = createQuotaStore(() => tr, () => locale, (next) => onConnectionChange(next));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

<div class="page-head"><div><h1>{tr('Quota')}</h1><p class="lede">{tr('Monitor provider quota and local usage from one place.')}</p></div></div>

{#if store.errorMessage}
  <div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{tr('Could not load quota')}</strong><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onclick={store.load}>{tr('Retry')}</button></div>
{:else if store.loading}
  <div class="metrics" aria-label={tr('Loading')}>{#each Array(4) as _, i (i)}<div class="metric"><dt>{tr('Loading')}</dt><dd>—</dd></div>{/each}</div>
{:else}
  <dl class="metrics">
    <div class="metric"><dt>{tr('Providers Monitored')}</dt><dd>{store.views.length}</dd></div>
    <div class="metric"><dt>{tr('Avg Utilization')}</dt><dd>{store.avgUtil === null ? '—' : `${store.avgUtil}%`}</dd></div>
    <div class="metric"><dt>{tr('Needs Attention')}</dt><dd>{store.attentionAccounts.length}</dd></div>
    <div class="metric"><dt>{tr('Accounts')}</dt><dd>{store.totalAccounts}</dd></div>
  </dl>
  <section class="panel">
    <div class="sec-head"><div><h2>{tr('Quota by provider')}</h2><p>{tr('Quota by account and key. Upstream quotas are informational — they never change provider routing.')}</p></div><div class="toolbar"><label class="search"><Search size={15} /><input type="search" value={store.searchQuery} placeholder={tr('Search accounts or keys')} aria-label={tr('Search accounts or keys')} oninput={(event) => (store.searchQuery = event.currentTarget.value)} /></label><button class="btn btn--sm" type="button" onclick={store.refresh} disabled={store.refreshing}><RefreshCw size={14} />{store.refreshing ? tr('Refreshing…') : tr('Refresh')}</button></div></div>
    {#each store.visibleViews as view (view.provider.id)}
      <article class="card" id="quota-card-{view.provider.id}">
        <div class="card-head"><div class="card-title">{view.provider.name}</div><span class="status {store.statusClass(view)}">{view.maxUsed === null ? '—' : `${store.remainingPercent(view.maxUsed)}%`}</span></div>
        <p class="card-sub">{view.plan ? tr('{plan} plan', { plan: view.plan }) : view.provider.base_url}{store.worstQuota(view) ? ` · ${store.worstQuota(view)?.label}` : ''}</p>
        <div class="progress"><i class:is-fail={(view.maxUsed ?? 0) >= 90} class:is-warn={(view.maxUsed ?? 0) >= 70 && (view.maxUsed ?? 0) < 90} style="width:{Math.min(100, view.maxUsed ?? 0)}%"></i></div>
        {#if view.attentionCount > 0}<span class="badge badge--warn">{view.attentionCount} {tr('Needs Attention')}</span>{/if}
      </article>
    {/each}
    {#if !store.visibleViews.length}<p class="empty">{tr('No providers match the current filters.')}</p>{/if}
  </section>
{/if}
