<script lang="ts">
  import { onDestroy } from 'svelte';
  import { AlertTriangle, Check, ChevronDown, Copy } from '@lucide/svelte';
  import { copyText } from '../../lib/clipboard';
  import { formatCount, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import QuotaMeter from './QuotaMeter.svelte';
  import type { ProviderQuotaView, QuotaStore } from './quota.store.svelte';

  let { view, store, tr, locale }: { view: ProviderQuotaView; store: QuotaStore; tr: Translate; locale: Locale } = $props();
  const logo = $derived(store.providerCardLogo(view.provider));
  const worst = $derived(store.worstQuota(view));
  const remaining = $derived(view.maxUsed === null ? null : store.remainingPercent(view.maxUsed));
  const accountsId = $derived(`quota-accounts-${view.provider.id}`);
  const accounts = $derived(store.accountsForSearch(view));
  const searchMatchedAccount = $derived(accounts !== view.accountViews);
  const expanded = $derived(searchMatchedAccount || view.expanded || view.accounts.length <= 1);
  let copiedId = $state('');
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => { if (copyTimer) clearTimeout(copyTimer); });

  async function copyAccountName(name: string, keyId: string): Promise<void> {
    if (!(await copyText(name))) return;
    copiedId = keyId;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copiedId = ''), 2000);
  }
</script>

<article class="card quota-card" id="quota-card-{view.provider.id}">
  <div class="quota-card-head">
    <div class="quota-provider">
      <span class="icon-tile" aria-hidden="true">
        {#if logo}
          <img src={logo} alt="" loading="lazy" referrerpolicy="no-referrer" />
        {:else}
          {view.provider.name.slice(0, 2).toUpperCase()}
        {/if}
      </span>
      <div class="quota-provider-copy">
        <h3 title={view.provider.name}>{view.provider.name}</h3>
        <div class="quota-provider-url" title={view.provider.base_url}>{view.provider.base_url}</div>
      </div>
    </div>
    {#if remaining !== null}
      <span class="quota-ring" role="progressbar"
        aria-label={tr('{percent}% remaining', { percent: remaining })}
        aria-valuenow={remaining} aria-valuemin="0" aria-valuemax="100"
        style={store.remainingRingStyle(remaining)}><span>{remaining}%</span></span>
    {/if}
  </div>

  <div class="quota-card-summary">
    {#if worst}<strong>{worst.label}</strong>{/if}
    {#if view.plan}<span>{tr('{plan} plan', { plan: view.plan })}</span>{/if}
    {#if view.attentionCount > 0}
      <div class="quota-attention-banner" role="status">
        <AlertTriangle size={14} aria-hidden="true" />
        <span>{view.attentionCount} {tr('Needs attention')}</span>
      </div>
    {/if}
  </div>

  {#if view.accounts.length > 1 && !searchMatchedAccount}
    <button class="quota-accounts-toggle" type="button" aria-expanded={expanded} aria-controls={accountsId}
      onclick={() => store.toggleExpanded(view)}>
      <span>{tr('{count} accounts', { count: view.accounts.length })}</span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
  {/if}

  <div class="quota-accounts" id={accountsId} hidden={!expanded}>
    {#if expanded}
      {#each accounts as accountView (accountView.account.key_id)}
        {@const account = accountView.account}
        {@const tone = store.accountStatusTone(account.status)}
        <div class="account-row" data-account-key-id={account.key_id}>
          <div class="account-head">
            <div class="account-name-row">
              <strong class="account-name" title={account.name}>{store.displayAccountName(account.name || tr('key'))}</strong>
              {#if account.name}
                <button class="row-icon" type="button" aria-label={`${tr('Copy')}: ${account.name}`}
                  title={`${tr('Copy')}: ${account.name}`} onclick={() => void copyAccountName(account.name, account.key_id)}>
                  {#if copiedId === account.key_id}<Check size={14} aria-hidden="true" />{:else}<Copy size={14} aria-hidden="true" />{/if}
                </button>
              {/if}
            </div>
            <div class="account-badges">
              <span class="badge {tone === 'ok' ? 'badge--ok' : tone === 'warn' ? 'badge--warn' : tone === 'bad' ? 'badge--fail' : 'badge--off'}"
                title={store.checkedLabel(account) ?? store.accountStatusLabel(account.status)}>{store.accountStatusLabel(account.status)}</span>
              {#if accountView.needsAttention}
                <span class="quota-attention-banner"><AlertTriangle size={13} aria-hidden="true" />{tr('Needs attention')}</span>
              {/if}
            </div>
          </div>
          {#each accountView.quotas.slice(0, 3) as quota, i (i)}
            <QuotaMeter {quota} {store} {tr} />
          {:else}
            <p class="quota-account-summary">{store.accountSummary(accountView)}</p>
          {/each}
          {#each Object.entries(account.local_meter?.windows ?? {}) as [window, data] (window)}
            <p class="quota-account-summary">{window} · {tr('{count} requests', { count: data.requests })} · {tr('{count} tokens', { count: formatCount(data.input_tokens + data.output_tokens, locale) })}</p>
          {/each}
          <button class="btn btn--sm quota-detail-button" type="button" onclick={() => store.openDetail(view, accountView)}>{tr('View details')}</button>
        </div>
      {/each}
    {/if}
  </div>
</article>
