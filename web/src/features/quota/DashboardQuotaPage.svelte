<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { AlertTriangle, Check, Copy } from '@lucide/svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { formatCount } from '../../lib/format';
  import { copyText } from '../../lib/clipboard';
  import { modalLayer } from '../../lib/modal-layer';
  import type { ProviderQuotaView } from './quota.store.svelte';
  import { createQuotaStore, type ConnectionState } from './quota.store.svelte';
  import './quota-v2.css';

  interface Props { tr: Translate; locale: Locale; onConnectionChange: (state: ConnectionState) => void }
  let { tr, locale, onConnectionChange }: Props = $props();
  const store = createQuotaStore(() => tr, () => locale, (next) => onConnectionChange(next));
  let unmount = () => {};
  let copiedAccountId = $state('');
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); if (copyTimer) clearTimeout(copyTimer); });

  async function copyAccountName(name: string, keyId: string): Promise<void> {
    if (!(await copyText(name))) return;
    copiedAccountId = keyId;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copiedAccountId = ''), 2000);
  }
</script>

<div class="page-head"><div><h1>{tr('Quota')}</h1><p class="lede">{tr('Monitor provider quota and local usage from one place.')}</p></div><div class="actions"><button class="btn" type="button" onclick={store.expandAll}>{tr('Expand')}</button><button class="btn btn--solid" type="button" onclick={store.refresh} disabled={store.refreshing}>{store.refreshing ? tr('Refreshing…') : tr('Refresh')}</button></div></div>

{#if store.errorMessage}
  <div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{tr('Could not load quota')}</strong><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onclick={store.load}>{tr('Retry')}</button></div>
{:else if store.loading}
  <div class="metrics" aria-label={tr('Loading')}>{#each Array(4) as _, i (i)}<div class="metric"><dt>{tr('Loading')}</dt><dd>—</dd></div>{/each}</div>
  <div class="panel quota-section" aria-hidden="true">{#each Array(3) as _, i (i)}<div class="card quota-card quota-skeleton"><span></span><span></span><span></span></div>{/each}</div>
{:else}
  <dl class="metrics">
    <div class="metric"><dt>{tr('Providers Monitored')}</dt><dd>{store.views.length}</dd></div>
    <div class="metric"><dt>{tr('Avg Utilization')}</dt><dd>{store.avgUtil === null ? '—' : `${store.avgUtil}%`}</dd></div>
    <div class="metric"><dt>{tr('Needs Attention')}</dt><dd>{store.attentionAccounts.length}</dd></div>
    <div class="metric"><dt>{tr('Accounts')}</dt><dd>{store.totalAccounts}</dd></div>
  </dl>
  <section class="panel quota-section">
    <div class="sec-head"><div><h2>{tr('Quota by provider')}</h2><p>{tr('Quota by account and key. Upstream quotas are informational — they never change provider routing.')}</p></div><label class="field field--inline quota-search"><span>{tr('Search accounts or keys')}</span><input class="input" type="search" value={store.searchQuery} placeholder={tr('Search providers...')} oninput={(event) => (store.searchQuery = event.currentTarget.value)} /></label></div>
    <div class="quota-grid">
    {#each store.visibleViews as view (view.provider.id)}
      <article class="card quota-card" id="quota-card-{view.provider.id}">
        <div class="quota-card-head">
          <div class="quota-provider"><span class="icon-tile">{#if store.providerCardLogo(view.provider)}<img src={store.providerCardLogo(view.provider) ?? ''} alt="" loading="lazy" referrerpolicy="no-referrer" />{:else}<span aria-hidden="true">{view.provider.name.slice(0, 2).toUpperCase()}</span>{/if}</span><div><h2>{view.provider.name}</h2><div class="sub" title={view.provider.base_url}>{view.provider.base_url}</div></div></div>
          {#if view.maxUsed === null}
            <span class="status {store.statusClass(view)}">—</span>
          {:else}
            {@const remaining = store.remainingPercent(view.maxUsed)}
            <span class="quota-ring" role="progressbar" aria-label={tr('{percent}% remaining', { percent: remaining })} aria-valuenow={remaining} aria-valuemin="0" aria-valuemax="100" style={store.remainingRingStyle(remaining)}><span>{remaining}%</span></span>
          {/if}
        </div>
        <p class="card-sub">{view.plan ? tr('{plan} plan', { plan: view.plan }) : view.provider.base_url}{store.worstQuota(view) ? ` · ${store.worstQuota(view)?.label} · ${store.remainingPercent(store.worstQuota(view)?.used_percent ?? 0)}% ${tr('remaining')}` : ''}</p>
        {#if view.attentionCount > 0}<div class="quota-attention-banner" role="status"><AlertTriangle size={14} aria-hidden="true" /><span>{view.attentionCount} {tr('Needs attention')}</span></div>{/if}
        {#if view.expanded || view.accounts.length <= 1}
          {#each view.accountViews as accountView (accountView.account.key_id)}
            <div class="account-row" data-account-key-id={accountView.account.key_id}>
              <div class="account-head"><div class="account-head-main"><div class="account-name-row"><strong class="account-name" title={accountView.account.name}>{store.displayAccountName(accountView.account.name || tr('key'))}</strong><button class="row-icon" type="button" aria-label={`${tr('Copy')}: ${accountView.account.name}`} title={`${tr('Copy')}: ${accountView.account.name}`} onclick={() => void copyAccountName(accountView.account.name, accountView.account.key_id)}>{#if copiedAccountId === accountView.account.key_id}<Check size={13} aria-hidden="true" />{:else}<Copy size={13} aria-hidden="true" />{/if}</button></div><div class="account-badges"><span class="badge {accountView.account.status === 'fresh' ? 'badge--ok' : accountView.account.status === 'stale' ? 'badge--warn' : 'badge--off'}" title={store.checkedLabel(accountView.account) ?? store.accountStatusLabel(accountView.account.status)}>{store.accountStatusLabel(accountView.account.status)}</span>{#if accountView.needsAttention}<span class="quota-attention-banner" role="status"><AlertTriangle size={13} aria-hidden="true" /><span>{tr('Needs attention')}</span></span>{/if}</div></div><button class="btn btn--sm" type="button" onclick={() => store.openDetail(view, accountView)}>{tr('View details')}</button></div>
              <p class="card-sub">{store.accountSummary(accountView)}</p>
              {#each accountView.quotas.slice(0, 3) as quota, i (i)}
                <div class="quota-meter-row"><div class="card-head"><span class="small muted">{quota.label}{store.resetLabel(quota) ? ` · ${store.resetLabel(quota)}` : ''}</span><span class="num">{store.quotaValue(quota)}</span></div><div class="progress" role="progressbar" aria-label={tr('{percent}% remaining', { percent: store.remainingPercent(quota.used_percent) })} aria-valuenow={store.remainingPercent(quota.used_percent)} aria-valuemin="0" aria-valuemax="100"><i style={store.quotaBarStyle(quota.used_percent)}></i></div></div>
              {/each}
              {#if accountView.account.local_meter}{#each Object.entries(accountView.account.local_meter.windows) as [window, data] (window)}<p class="small muted">{window} · {tr('{count} requests', { count: data.requests })} · {tr('{count} tokens', { count: formatCount(data.input_tokens + data.output_tokens, locale) })}</p>{/each}{/if}
            </div>
          {/each}
        {:else}
          <p class="card-sub">{tr('{count} accounts', { count: view.accounts.length })} · {store.accountSummary(view.accountViews[0])}</p>
        {/if}
      </article>
    {:else}
      <p class="empty">{store.views.length ? tr('No quota data reported') : tr('No providers configured.')} {store.searchQuery ? tr('Search accounts or keys') : tr('No configured provider reports usage data.')}</p>
    {/each}
    </div>
  </section>

  <dialog class="modal modal--drawer" use:modalLayer={{ open: store.detailOpen, handleDismiss: true }} onclose={() => (store.detailOpen = false)}>
    <div class="modal-head"><div><h2>{tr('{name} quota', { name: store.detailView?.provider.name ?? tr('Provider') })}</h2><p>{store.detailView?.plan ? tr('{plan} plan', { plan: store.detailView.plan }) : store.detailView?.provider.base_url}</p></div></div>
    <div class="modal-body">
      {#if store.detailAccount}<div class="card"><div class="card-head"><strong>{store.detailAccount.account.name || tr('key')}</strong><span class="badge">{store.accountStatusLabel(store.detailAccount.account.status)}</span></div><p class="card-sub">{store.accountSummary(store.detailAccount)}</p></div>{/if}
      {#each (store.detailAccount ? store.detailAccount.quotas : store.detailView?.quotas ?? []) as quota, i (i)}<div><div class="card-head"><span class="small muted">{quota.label}{store.resetLabel(quota) ? ` · ${store.resetLabel(quota)}` : ''}</span><span class="num">{store.quotaValue(quota)}</span></div><div class="progress" role="progressbar" aria-label={tr('{percent}% remaining', { percent: store.remainingPercent(quota.used_percent) })} aria-valuenow={store.remainingPercent(quota.used_percent)} aria-valuemin="0" aria-valuemax="100"><i style={store.quotaBarStyle(quota.used_percent)}></i></div></div>{/each}
      {#if !store.detailAccount && !store.detailView?.quotas.length}<p class="card-sub">{store.detailView?.error ?? tr('No quota data reported for this provider.')}</p>{/if}
      <p class="form-note">{tr('Quota values are informational and never change provider routing.')}</p>
    </div>
    <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.detailOpen = false)}>{tr('Close')}</button></div>
  </dialog>
{/if}