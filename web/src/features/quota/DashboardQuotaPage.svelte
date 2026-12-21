<script lang="ts">
  import { onMount } from 'svelte';
  import { RefreshCw, Search } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import type { Locale } from '../../lib/i18n';
  import { formatCount, type Translate } from '../../lib/format';
  import QuotaMeter from './QuotaMeter.svelte';
  import QuotaProviderCard from './QuotaProviderCard.svelte';
  import { createQuotaStore, type ConnectionState } from './quota.store.svelte';
  import './quota-v2.css';

  interface Props { tr: Translate; locale: Locale; onConnectionChange: (state: ConnectionState) => void }
  let { tr, locale, onConnectionChange }: Props = $props();
  const store = createQuotaStore(() => tr, () => locale, (next) => onConnectionChange(next));
  let searchInput: HTMLInputElement | undefined = $state();
  const searching = $derived(Boolean(store.searchQuery.trim()));
  const allExpanded = $derived(store.visibleViews.filter((view) => view.accounts.length > 1).every((view) => view.expanded));
  const hasExpandable = $derived(store.visibleViews.some((view) => view.accounts.length > 1));
  onMount(() => store.mount());
  function clearSearch(): void {
    store.searchQuery = '';
    searchInput?.focus();
  }
</script>

<div class="page-head">
  <div><h1>{tr('Quota')}</h1><p class="lede">{tr('Monitor provider quota and local usage from one place.')}</p></div>
  <div class="actions">
    <button class="btn btn--solid quota-refresh" type="button" onclick={store.refresh}
      disabled={store.loading || store.refreshing}>
      <RefreshCw size={15} aria-hidden="true" />
      {store.refreshing ? tr('Refreshing…') : tr('Refresh')}
    </button>
  </div>
</div>

{#if store.errorMessage}
  <div class="banner banner--fail" role="alert">
    <div class="banner-body"><strong>{tr('Could not load quota')}</strong><p>{store.errorMessage}</p></div>
    <button class="btn btn--sm" type="button" onclick={store.load}>{tr('Retry')}</button>
  </div>
{:else}
  <div class="quota-board" aria-busy={store.loading}>
    {#if store.loading}<span class="sr-only" role="status">{tr('Loading quota providers…')}</span>{/if}
    <dl class="metrics quota-metrics">
      <div class="metric"><dt>{tr('Providers Monitored')}</dt><dd>{store.loading ? '—' : formatCount(store.views.length, locale)}</dd></div>
      <div class="metric"><dt>{tr('Avg Utilization')}</dt><dd>{store.loading || store.avgUtil === null ? '—' : `${store.avgUtil}%`}</dd></div>
      <div class="metric" class:quota-metric-alert={!store.loading && store.attentionAccounts.length > 0}>
        <dt>{tr('Needs Attention')}</dt><dd>{store.loading ? '—' : formatCount(store.attentionAccounts.length, locale)}</dd>
      </div>
      <div class="metric"><dt>{tr('Accounts')}</dt><dd>{store.loading ? '—' : formatCount(store.totalAccounts, locale)}</dd></div>
    </dl>

    <section class="panel quota-section" aria-labelledby="quota-board-title">
      <div class="quota-toolbar">
        <div>
          <h2 id="quota-board-title">{tr('Quota by provider')}</h2>
          <p>{tr('Quota by account and key. Upstream quotas are informational — they never change provider routing.')}</p>
        </div>
        {#if !store.loading && store.boardViews.length > 0}
          <div class="quota-toolbar-actions">
            <label class="quota-search">
              <span class="sr-only">{tr('Search accounts or keys')}</span>
              <Search size={16} aria-hidden="true" />
              <input class="input" type="search" bind:this={searchInput} bind:value={store.searchQuery} placeholder={tr('Search providers...')} />
            </label>
            {#if hasExpandable && !searching}
              <button class="btn" type="button" onclick={() => store.setAllExpanded(!allExpanded)}>
                {allExpanded ? tr('Collapse') : tr('Expand')}
              </button>
            {/if}
          </div>
        {/if}
      </div>

      <div class="quota-grid">
        {#if store.loading}
          {#each Array(4) as _, i (i)}
            <div class="card quota-card quota-skeleton" aria-hidden="true"><span></span><span></span><span></span></div>
          {/each}
        {:else}
          {#each store.visibleViews as view (view.provider.id)}
            <QuotaProviderCard {view} {store} {tr} {locale} />
          {:else}
            <div class="quota-empty" role="status">
              {#if searching}
                <strong>{tr('No matching providers')}</strong>
                <button class="btn btn--sm" type="button" onclick={clearSearch}>{tr('Clear search')}</button>
              {:else}
                <strong>{store.views.length ? tr('No quota data reported') : tr('No providers configured.')}</strong>
                <p>{tr('No configured provider reports usage data.')}</p>
              {/if}
            </div>
          {/each}
        {/if}
      </div>
    </section>
  </div>
{/if}

<Dialog variant="drawer" bind:open={store.detailOpen} ariaLabelledBy="quota-detail-title"
  copy={{ title: tr('{name} quota', { name: store.detailView?.provider.name ?? tr('Provider') }),
    kicker: store.detailView?.plan ? tr('{plan} plan', { plan: store.detailView.plan }) : undefined,
    closeLabel: tr('Close dialog') }}>
  <div class="quota-detail-content">
    {#if store.detailAccount}
      {@const account = store.detailAccount.account}
      <div class="quota-detail-account">
        <strong>{account.name || tr('key')}</strong>
        <span class="badge">{store.accountStatusLabel(account.status)}</span>
      </div>
      {#if store.checkedLabel(account)}<p class="quota-account-summary">{store.checkedLabel(account)}</p>{/if}
    {/if}
    {#each (store.detailAccount ? store.detailAccount.quotas : store.detailView?.quotas ?? []) as quota, i (i)}
      <QuotaMeter {quota} {store} {tr} />
    {:else}
      <p class="quota-account-summary">{store.detailAccount ? store.accountSummary(store.detailAccount) : tr('No quota data reported for this provider.')}</p>
    {/each}
    <p class="form-note">{tr('Quota values are informational and never change provider routing.')}</p>
  </div>
  <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.detailOpen = false)}>{tr('Close')}</button></div>
</Dialog>
