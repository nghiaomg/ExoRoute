<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Dialog from "../../components/ui/Dialog.svelte";
  import EmptyState from "../../components/ui/EmptyState.svelte";
  import StatsCard from "../../components/ui/StatsCard.svelte";
  import { onDestroy, onMount } from 'svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { formatCount } from '../../lib/format';
  import { createQuotaStore, type ConnectionState, type ProviderQuotaView } from './quota.store.svelte';

  interface Props {
    tr: Translate;
    locale: Locale;
    onConnectionChange: (state: ConnectionState) => void;
  }
  let { tr, locale, onConnectionChange }: Props = $props();
  const store = createQuotaStore(() => tr, () => locale, (next) => onConnectionChange(next));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

<div class="page-heading">
  <div class="heading-copy">
    <h1>{tr('Quota')}</h1>
    <p>{tr('Monitor provider quota and local usage from one place.')}</p>
  </div>
</div>

{#if store.errorMessage}
  <section class="course-card surface" aria-label={tr('Load error')}>
    <div class="card-title-row"><h2>{tr('Could not load quota')}</h2></div>
    <p class="card-subtitle">{store.errorMessage}</p>
    <div class="modal-actions">
      <Button class="page-action primary" type="button" onclick={store.load}>{tr('Retry')}</Button>
    </div>
  </section>
{:else if store.loading}
  <section class="stats-grid" aria-label={tr('Loading')}>
    {#each [0, 1, 2, 3] as i (i)}<StatsCard skeleton />{/each}
  </section>
{:else}
  <div class="page-surface">
    <section class="stats-grid" aria-label={tr('Quota overview')}>
      <StatsCard eyebrow={tr('Coverage')} value={store.views.length} title={tr('Providers Monitored')} trend={tr('{reporting} store.reporting, {missing} missing keys', {reporting: store.reporting.length, missing: store.missingKeys.length })} />
      <StatsCard eyebrow={tr('Utilization')} badge={{ tone: 'success', text: store.avgUtil === null ? undefined : `${store.avgUtil}%` }} value={store.avgUtil === null ? '—' : `${store.avgUtil}%`} title={tr('Avg Utilization')} trend={tr('Across reporting providers')} />
      <StatsCard eyebrow={tr('Limits')} value={store.attentionAccounts.length} title={tr('Needs Attention')} trend={store.nearLimitTrend} />
      <StatsCard eyebrow={tr('Accounts')} value={store.totalAccounts} title={tr('{count} accounts', { count: store.totalAccounts })} trend={tr('{count} keys', { count: store.totalAccounts })} />
    </section>

    <section class="course-card surface flex flex-col" id="quota-board" aria-labelledby="quota-heading">
      <div class="card-title-row">
        <h2 id="quota-heading">{tr('Quota by provider')}</h2>
        <div class="flex flex-wrap items-center gap-2">
          <label class="quota-search">
            <svg class="icon"><use href="#i-search" /></svg>
            <input type="search" value={store.searchQuery} placeholder={tr('Search accounts or keys')} aria-label={tr('Search accounts or keys')} oninput={(event) => (store.searchQuery = (event.currentTarget as HTMLInputElement).value)} />
          </label>
          <Button class="mini-add disabled:opacity-55 disabled:cursor-default" type="button" onclick={store.refresh} disabled={store.refreshing}>
            <svg class="icon"><use href="#i-store.refresh" /></svg>
            {store.refreshing ? tr('Refreshing…') : tr('Refresh')}
          </Button>
        </div>
      </div>
      <p class="card-subtitle">{tr('Quota by account and key. Upstream quotas are informational — they never change provider routing.')}</p>
      <div class="mt-3.5 grid gap-3">
        {#each store.visibleViews as view (view.provider.id)}
      <article
        class="flex min-w-0 flex-col gap-3 px-1 py-3.5 {(view.maxUsed ?? 0) >= 90 ? 'bg-db-accent-tint' : ''}"
        class:pending={view.usageIncomplete}
        id="quota-card-{view.provider.id}"
      >
            <div class="flex items-center gap-[11px]">
              <span class="course-icon">
                {#if store.providerCardLogo(view.provider)}
                  <img src={store.providerCardLogo(view.provider)} alt="" aria-hidden="true" class="block size-full p-[5px] object-contain" />
                {:else}
                  <svg class="icon"><use href="#{store.providerIcon(view.provider)}" /></svg>
                {/if}
              </span>
              <div class="course-copy">
                <strong>{view.provider.name}</strong>
                <span>{view.plan ? tr('{plan} plan', { plan: view.plan }) : view.provider.base_url}{store.worstQuota(view) ? ` · ${store.worstQuota(view)?.label} · ${store.remainingPercent(store.worstQuota(view)?.used_percent ?? 0)}% ${tr('remaining')}` : ''}</span>
              </div>
              {#if view.attentionCount > 0}
                <span class="quota-attention-badge" title={tr('Needs attention')}>{view.attentionCount}</span>
              {/if}
              <span class="status tabular-nums {store.statusClass(view)}" title={tr('Remaining quota')}>{view.maxUsed === null ? '—' : `${store.remainingPercent(view.maxUsed)}%`}</span>
              {#if view.accounts.length > 1}
                <button
                  type="button"
                  class="icon-button quota-expand-toggle"
                  aria-expanded={view.expanded}
                  aria-label={view.expanded ? tr('Hide keys') : tr('Show keys')}
                  onclick={() => store.toggleExpanded(view)}
                >
                  <svg class="icon" style="transform: rotate({view.expanded ? '180deg' : '0deg'})"><use href="#i-chevron-down" /></svg>
                </button>
              {/if}
            </div>

            {#if view.expanded || view.accounts.length <= 1}
              <div class="grid gap-3" data-account-list>
                {#each view.accountViews as accountView (accountView.account.key_id)}
                  <div class="quota-account-row" data-account-key-id={accountView.account.key_id}>
                    <div class="flex items-center justify-between gap-2">
                      <span class="quota-account-name">
                        <strong>{accountView.account.name || tr('key')}</strong>
                        <span class="quota-account-status quota-tone-{store.accountStatusTone(accountView.account.status)}">{store.accountStatusLabel(accountView.account.status)}</span>
                        {#if accountView.needsAttention}
                          <span class="quota-account-status quota-tone-bad">{tr('Needs attention')}</span>
                        {/if}
                      </span>
                      <span class="flex items-center gap-2">
                        {#if store.checkedLabel(accountView.account)}
                          <span class="text-meta text-muted">{store.checkedLabel(accountView.account)}</span>
                        {/if}
                        <button
                          type="button"
                          class="quota-account-store.refresh"
                          aria-label={tr('Refresh')}
                          title={tr('Refresh')}
                          onclick={() => void store.refreshAccount(view, accountView)}
                        ><svg class="icon"><use href="#i-store.refresh" /></svg></button>
                        <Button class="details-link" type="button" onclick={() => store.openDetail(view, accountView)}>{tr('View details')} <svg class="icon"><use href="#i-arrow-right" /></svg></Button>
                      </span>
                    </div>
                    <p class="quota-account-summary">{store.accountSummary(accountView)}</p>
                    <div class="grid gap-3">
                      {#if accountView.quotas.length}
                        {#each accountView.quotas.slice(0, 3) as quota, i (i)}
                          <div>
                            <div class="flex items-center justify-between gap-2 text-ellipsis whitespace-nowrap text-xs font-medium text-muted"><span>{quota.label}</span><span class="text-ink tabular-nums">{store.quotaValue(quota)}</span></div>
                            <div class="progress-track bg-[color-mix(in_srgb,var(--text-dim)_58%,var(--surface-sunken))]!" role="img" aria-label={tr('{percent}% remaining', { percent: store.remainingPercent(quota.used_percent) })}><div class="progress-fill h-full rounded-[inherit] transition-[background-size] duration-200" style={store.quotaBarStyle(quota.used_percent)}></div></div>
                          </div>
                        {/each}
                      {:else}
                        <div>
                          <div class="progress-track"><div class="progress-fill" style="width:0%"></div></div>
                        </div>
                      {/if}
                    </div>
                    {#if accountView.account.local_meter}
                      <div class="quota-local-meter">
                        {#each Object.entries(accountView.account.local_meter.windows) as [window, data] (window)}
                          <span>{window} · {tr('{count} requests', { count: data.requests })} · {tr('{count} tokens', { count: formatCount(data.input_tokens + data.output_tokens, locale) })}{data.cost_micro_usd != null ? ` · $${(data.cost_micro_usd / 1_000_000).toFixed(2)}` : ''}</span>
                        {/each}
                      </div>
                    {/if}
                  </div>
                {/each}
                {#if (view as ProviderQuotaView & { nextCursor?: string | null }).nextCursor}
                  <Button class="details-link self-start" type="button" disabled={view.loadMoreBusy} onclick={() => void store.loadMoreAccounts(view)}>
                    {view.loadMoreBusy ? tr('Refreshing…') : tr('Load more accounts')}
                  </Button>
                {/if}
              </div>
            {/if}

            {#if view.accounts.length > 1 && !view.expanded}
              <p class="quota-collapsed-summary">{tr('{count} accounts', { count: view.accounts.length })} · {store.accountSummary(view.accountViews[0])}</p>
            {/if}
          </article>
        {/each}
        {#if !store.visibleViews.length}
          <EmptyState
            title={store.views.length ? tr('No quota data reported') : tr('No providers configured.')}
            description={store.searchQuery ? tr('Search accounts or keys') : tr('No configured provider reports usage data.')}
          />
        {/if}
      </div>
    </section>
  </div>
{/if}

<!-- Quota detail dialog -->
<Dialog copy={{ title: tr('{name} quota', { name: store.detailView?.provider.name ?? tr('Provider') }), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.detailOpen} variant='wide'>
  <p class="modal-description">{store.detailView?.plan ? tr('{plan} plan', { plan: store.detailView.plan }) : store.detailView?.provider.base_url}</p>
    {#if store.detailAccount}
      <div class="quota-detail-account">
        <span class="quota-detail-account-name">{store.detailAccount.account.name || tr('key')}</span>
        <span class="quota-account-status quota-tone-{store.accountStatusTone(store.detailAccount.account.status)}">{store.accountStatusLabel(store.detailAccount.account.status)}</span>
        {#if store.checkedLabel(store.detailAccount.account)}
          <span class="text-meta text-muted">{store.checkedLabel(store.detailAccount.account)}</span>
        {/if}
      </div>
      <p class="quota-account-summary">{store.accountSummary(store.detailAccount)}</p>
    {/if}
    <div class="grid gap-3.5">
      {#if store.detailAccount ? store.detailAccount.quotas.length : store.detailView?.quotas.length}
        {#each (store.detailAccount ? store.detailAccount.quotas : store.detailView?.quotas ?? []) as quota, i (i)}
          <div>
            <div class="mb-1.5 flex items-center justify-between gap-2 text-ellipsis whitespace-nowrap text-xs font-medium text-muted">
              <span>{quota.label}{store.resetLabel(quota) ? ` · ${store.resetLabel(quota)}` : ''}</span>
              <span class="text-ink tabular-nums">{store.quotaValue(quota)}</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill h-full rounded-[inherit] transition-[background-size] duration-200" style={store.quotaBarStyle(quota.used_percent)}></div>
            </div>
          </div>
        {/each}
      {:else}
        <p class="card-subtitle">{store.detailAccount ? tr('No quota data for this key') : (store.detailView?.error ?? tr('No quota data reported for this provider.'))}</p>
      {/if}
      {#each (store.detailAccount ? [store.detailAccount.account] : store.detailView?.accounts ?? []) as account (account.key_id)}
        {#if account.local_meter}
          <div>
            <div class="mb-1.5 flex items-center justify-between gap-2 text-ellipsis whitespace-nowrap text-xs text-muted"><span>{tr('Local usage · {name}', { name: account.name || tr('key') })}</span><span class="text-ink tabular-nums">{tr('{count} windows', { count: Object.keys(account.local_meter.windows).length })}</span></div>
            {#each Object.entries(account.local_meter.windows) as [window, data] (window)}
              <div class="mb-1.5 flex items-center justify-between gap-2 ps-3.5 text-ellipsis whitespace-nowrap text-xs text-muted">
                <span>{window} · {tr('{count} requests', { count: data.requests })} · {tr('{count} tokens', { count: formatCount(data.input_tokens + data.output_tokens, locale) })}</span>
                <span class="text-ink tabular-nums">{data.cost_micro_usd != null ? ` · $${(data.cost_micro_usd / 1_000_000).toFixed(2)}` : '—'}</span>
              </div>
            {/each}
          </div>
        {/if}
      {/each}
    </div>
    <p class="form-note">{tr('Quota values are informational and never change provider routing.')}</p>
    <div class="modal-actions">
      <Button class="page-action" type="button" data-close-modal onclick={() => (store.detailOpen = false)}>{tr('Close')}</Button>
    </div>
  </Dialog>

<style>
  .quota-search {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    min-width: min(280px, 100%);
    padding: 0.45rem 0.7rem;
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--muted);
  }
  .quota-search input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: var(--text-sm);
  }
  .quota-attention-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.5rem;
    height: 1.5rem;
    padding: 0 0.35rem;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--db-danger, var(--chart-critical)) 16%, var(--surface));
    color: var(--db-danger, var(--chart-critical));
    font-size: var(--text-xs);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .quota-expand-toggle {
    transform: none;
  }
  .quota-account-row {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    padding: 0.8rem 0.9rem;
    border-radius: var(--radius-card);
    background: var(--surface);
  }
  .quota-account-name {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.45rem;
    min-width: 0;
  }
  .quota-account-name strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink);
    font-size: var(--text-sm);
  }
  .quota-account-status {
    display: inline-flex;
    align-items: center;
    padding: 0.1rem 0.45rem;
    border-radius: var(--radius-pill);
    font-size: var(--text-2xs);
    font-weight: 700;
    line-height: 1.5;
    white-space: nowrap;
  }
  .quota-tone-ok { background: color-mix(in srgb, var(--mint) 16%, var(--surface)); color: var(--good-text); }
  .quota-tone-warn { background: color-mix(in srgb, var(--accent) 16%, var(--surface)); color: var(--accent-text); }
  .quota-tone-bad { background: color-mix(in srgb, var(--db-danger, var(--chart-critical)) 16%, var(--surface)); color: var(--db-danger, var(--chart-critical)); }
  .quota-tone-muted { background: var(--surface-sunken); color: var(--muted); }
  .quota-account-summary {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .quota-account-store.refresh {
    display: inline-grid;
    place-items: center;
    width: 1.75rem;
    height: 1.75rem;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }
  .quota-account-store.refresh:hover { background: var(--surface-hover); color: var(--ink); }
  .quota-local-meter {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.9rem;
    color: var(--muted);
    font-size: var(--text-2xs);
  }
  .quota-collapsed-summary {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-xs);
    margin-block: 0;
  }
  .quota-detail-account {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.45rem;
    margin-bottom: 0.6rem;
  }
  .quota-detail-account-name {
    color: var(--ink);
    font-size: var(--text-sm);
    font-weight: 700;
  }
</style>
