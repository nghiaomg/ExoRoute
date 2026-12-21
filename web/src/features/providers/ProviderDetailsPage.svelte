<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { formatCompactTokenTotal, formatCount } from '../../lib/format';
  import type { Provider } from '../../lib/types';
  import Button from '../../components/ui/Button.svelte';
  import ProviderConfigDialog from './ProviderConfigDialog.svelte';
  import ProviderDetailHeader from './ProviderDetailHeader.svelte';
  import ProviderKeysCard from './ProviderKeysCard.svelte';
  import ProviderModelCatalog from './ProviderModelCatalog.svelte';
  import ProviderModelRouting from './ProviderModelRouting.svelte';
  import { createProviderDetailStore } from './provider-detail.store.svelte';

  interface Props { provider: Provider; tr: Translate; locale: Locale; onBack: () => void; onManageKeys: (provider: Provider) => void; onProviderChanged: () => void; onProviderUpdated: (provider: Provider) => void; onDelete: (provider: Provider) => void; onNavigateToCombo?: (id: string) => void }
  let { provider, tr, locale, onBack, onManageKeys, onProviderChanged, onProviderUpdated, onDelete, onNavigateToCombo = () => {} }: Props = $props();
  const store = createProviderDetailStore(() => tr, () => provider, () => onProviderChanged(), (updated) => onProviderUpdated(updated));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncProvider(); });

  type DetailTab = 'overview' | 'accounts' | 'keys' | 'models' | 'routing' | 'test' | 'settings';
  const tabLabels: Record<DetailTab, string> = { overview: 'Overview', accounts: 'Account', keys: 'API keys', models: 'Models', routing: 'Routing', test: 'Test model', settings: 'Settings' };
  const supportsKeys = $derived(provider.capabilities?.api_keys ?? !store.isOAuthProvider);
  const tabs = $derived((Object.keys(tabLabels) as DetailTab[]).filter((tab) =>
    (tab !== 'accounts' || store.isOAuthProvider) && (tab !== 'keys' || supportsKeys)));
  const OAuthPanel = $derived(store.authPanel?.oauth);
  const credentialLabel = $derived(store.isOAuthProvider ? (supportsKeys ? 'Credentials' : 'Accounts') : 'API keys');
  let activeTab = $state<DetailTab>('overview');
  const stats = $derived(store.providerStats);
  const keyCount = $derived(provider.api_key_count ?? 0);
  const modelCount = $derived(provider.model_count ?? 0);
  const tabClass = (tab: DetailTab) =>
    'h-9 cursor-pointer border-0 border-b-2 bg-transparent px-3 text-[13px] transition-colors ' +
    (activeTab === tab
      ? 'border-b-[3px] border-accent bg-accent-tint font-semibold text-ink'
      : 'border-transparent text-muted hover:text-ink');
  const panelClass = 'min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface p-5';
  const kvRow = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 border-b border-[var(--rule)] py-2 last:border-b-0';
</script>

<div class="grid min-w-0 max-w-full gap-[18px]">
  {#if store.isFreebuff}
    <div class="rounded-xl border border-warn/35 bg-warn/10 p-4" role="alert">
      <strong class="text-sm font-semibold">{tr('Account Ban Risk Warning')}</strong>
      <p class="mt-1 text-[13px] leading-normal text-muted">{tr('Using Freebuff with a CodeBuff auth token carries a high risk of upstream account suspension or ban. Session rejections (such as HTTP 409) often indicate provider restrictions. We strongly recommend using secondary or disposable accounts.')}</p>
    </div>
  {/if}

  <dl class="grid gap-px overflow-hidden rounded-[10px] border border-[var(--rule)] bg-line sm:grid-cols-2 xl:grid-cols-4">
    <div class="min-w-0 bg-surface px-5 py-[18px]"><dt class="text-[13px] text-muted">{tr('Requests')}</dt><dd class="mt-1.5 text-[26px] font-semibold tracking-[-0.02em] tabular-nums [overflow-wrap:anywhere]">{stats ? formatCount(stats.requests, locale) : '—'}</dd><p class="mt-1.5 text-[13px] text-muted">{formatCount(keyCount, locale)} {tr(credentialLabel)}</p></div>
    <div class="min-w-0 bg-surface px-5 py-[18px]"><dt class="text-[13px] text-muted">{tr('Token volume')}</dt><dd class="mt-1.5 text-[26px] font-semibold tracking-[-0.02em] tabular-nums [overflow-wrap:anywhere]">{stats ? formatCompactTokenTotal(stats.input_tokens + stats.output_tokens, locale) : '—'}</dd><p class="mt-1.5 text-[13px] text-muted">{modelCount} {tr('Models')}</p></div>
    <div class="min-w-0 bg-surface px-5 py-[18px]"><dt class="text-[13px] text-muted">{tr('Average latency')}</dt><dd class="mt-1.5 text-[26px] font-semibold tracking-[-0.02em] tabular-nums [overflow-wrap:anywhere]">{stats ? formatCount(Math.round(stats.average_latency_ms), locale) : '—'}<small class="ml-0.5 text-[15px] font-medium text-muted">ms</small></dd><p class="mt-1.5 text-[13px] text-muted">{provider.model_prefix ?? '—'}</p></div>
    <div class="min-w-0 bg-surface px-5 py-[18px]"><dt class="text-[13px] text-muted">{tr('Error rate')}</dt><dd class="mt-1.5 text-[26px] font-semibold tracking-[-0.02em] tabular-nums [overflow-wrap:anywhere]">{stats ? `${Math.max(0, Math.round((100 - stats.success_rate) * 10) / 10)}%` : '—'}</dd><p class="mt-1.5 text-[13px] text-muted">{stats ? formatCount(stats.requests - stats.successes, locale) : '—'} {tr('Failed')}</p></div>
  </dl>

  <div class="flex max-w-full flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)]">
    <div class="flex flex-wrap gap-1" role="tablist" aria-label={tr('Provider details')}>
      {#each tabs as tab (tab)}<button class={tabClass(tab)} type="button" role="tab" id="tab-{tab}" aria-selected={activeTab === tab} onclick={() => (activeTab = tab)}>{tr(tabLabels[tab])}</button>{/each}
    </div>
  </div>

  <div class="min-w-0 max-w-full pt-5" role="tabpanel" aria-labelledby="tab-{activeTab}">
    {#if activeTab === 'overview'}
      <div class="grid gap-4 min-[901px]:grid-cols-2">
        <div class="grid gap-6">
          <section class="min-w-0" aria-label={tr('Connection info')}>
            <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-base font-semibold">{tr('Connection info')}</h2><p class="mt-0.5 text-[13px] text-muted">{tr('Base URL')}</p></div></div>
            <dl class="grid">
              <div class={kvRow}><dt class="text-xs text-muted">{tr('Base URL')}</dt><dd class="m-0 text-right font-mono text-[13px] [overflow-wrap:anywhere]">{provider.base_url}</dd></div>
              <div class={kvRow}><dt class="text-xs text-muted">{tr('Protocol')}</dt><dd class="m-0 text-right text-[13px]">{provider.preferred_protocol}</dd></div>
              <div class={kvRow}><dt class="text-xs text-muted">{tr('Model prefix')}</dt><dd class="m-0 text-right font-mono text-[13px]">{provider.model_prefix ?? '—'}</dd></div>
              <div class={kvRow}><dt class="text-xs text-muted">{tr('Auth')}</dt><dd class="m-0 text-right text-[13px]">{store.isOAuthProvider ? tr(supportsKeys ? 'OAuth + API key' : 'OAuth 2.0') : provider.auth_type}</dd></div>
              <div class={kvRow}><dt class="text-xs text-muted">{tr('Created')}</dt><dd class="m-0 text-right text-[13px]">{'created_at' in provider ? String(provider.created_at ?? '—') : '—'}</dd></div>
            </dl>
            {#if !store.isOAuthProvider}<div class="mt-4 overflow-auto rounded-[9px] border border-[var(--rule)] bg-surface-sunken p-3"><pre class="m-0 whitespace-pre-wrap font-mono text-[11.5px] leading-[1.55] text-muted">curl {provider.base_url}/chat/completions \n  -H "Authorization: Bearer &lt;key&gt;" \n  -H "Content-Type: application/json"</pre></div>{/if}
          </section>
          <section class="min-w-0" aria-label={tr('Recent requests')}>
            <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-base font-semibold">{tr('Recent requests')}</h2><p class="mt-0.5 text-[13px] text-muted">{tr('No requests recorded yet')}</p></div></div>
            <div class="overflow-x-auto"><table class="w-full border-collapse text-sm"><thead><tr><th class="border-b border-ink pb-3 pr-3 text-left text-xs font-medium whitespace-nowrap text-muted">{tr('Time')}</th><th class="border-b border-ink pb-3 pr-3 text-left text-xs font-medium whitespace-nowrap text-muted">{tr('Status')}</th><th class="border-b border-ink pb-3 text-left text-xs font-medium whitespace-nowrap text-muted">{tr('Model')}</th></tr></thead><tbody><tr><td colspan="3" class="border-b border-[var(--rule)] py-5 text-center text-muted">{tr('No requests recorded yet')}</td></tr></tbody></table></div>
          </section>
        </div>
        <div class="grid gap-6">
          <section class="min-w-0" aria-label={tr('Health (24h)')}>
            <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-base font-semibold">{tr('Health (24h)')}</h2></div></div>
            <div class="flex h-[130px] items-end gap-[3px] border-b border-[var(--rule)]" role="img" aria-label={tr('Health (24h)')}>{#each Array(12) as _, index (index)}<span class="flex-1 rounded-t-[3px] bg-accent/25 transition-colors hover:bg-accent" style="height:{20 + ((index * 17) % 70)}%"></span>{/each}</div>
            <div class="mt-1.5 flex justify-between text-[11px] text-muted"><span>00:00</span><span>12:00</span><span>23:00</span></div>
          </section>
          <section class="min-w-0" aria-label={tr('Quota')}>
            <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-base font-semibold">{tr('Quota')}</h2><p class="mt-0.5 text-[13px] text-muted">{tr('No requests recorded yet')}</p></div></div>
            <dl class="grid"><div class={kvRow}><dt class="text-xs text-muted">{tr('Requests')}</dt><dd class="m-0 text-right text-[13px]">{stats ? formatCount(stats.requests, locale) : '—'}</dd></div></dl>
          </section>
        </div>
      </div>
    {:else if activeTab === 'accounts' && store.isOAuthProvider}
      <section class={panelClass + ' grid gap-5'}>
        {#if OAuthPanel}
          <OAuthPanel providerId={provider.id} providerAdapterId={provider.adapter_id} providerName={provider.name} open={true} {tr} onConnected={store.handleProviderChanged} />
        {:else}
          <p class="text-sm text-muted" role="status">{tr('OAuth sign-in is unavailable for this adapter.')}</p>
        {/if}
        <ProviderKeysCard {provider} {tr} {locale} credentialType="oauth" refreshToken={store.keysRefresh} onProviderChanged={store.handleProviderChanged} />
      </section>
    {:else if activeTab === 'keys' && supportsKeys}
      <section class={panelClass + ' grid gap-5'}>
        <ProviderKeysCard {provider} {tr} {locale} credentialType={store.isOAuthProvider ? 'api_key' : undefined} refreshToken={store.keysRefresh} onProviderChanged={store.handleProviderChanged} onAddKey={() => onManageKeys(provider)} />
      </section>
    {:else if activeTab === 'models'}
      <div class={panelClass}><ProviderModelCatalog {provider} open={true} {tr} onProviderChanged={onProviderChanged} /></div>
    {:else if activeTab === 'routing'}
      <div class={panelClass}><ProviderModelRouting {provider} {tr} /></div>
    {:else if activeTab === 'test'}
      <div class={panelClass}><h2 class="text-base font-semibold">{tr('Test model')}</h2><p class="mt-2 text-xs leading-normal text-muted">{tr('No requests recorded yet')}</p></div>
    {:else}
      <section class={panelClass}>
        <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-base font-semibold">{tr('Provider settings')}</h2></div></div>
        <dl class="grid"><div class={kvRow}><dt class="text-xs text-muted">{tr('Base URL')}</dt><dd class="m-0 text-right font-mono text-[13px] [overflow-wrap:anywhere]">{provider.base_url}</dd></div><div class={kvRow}><dt class="text-xs text-muted">{tr('Model prefix')}</dt><dd class="m-0 text-right font-mono text-[13px]">{provider.model_prefix ?? '—'}</dd></div></dl>
        <Button variant="primary" type="button" class="mt-4" onclick={() => (store.configDialogOpen = true)}>{tr('Provider settings')}</Button>
      </section>
    {/if}
  </div>
</div>

<ProviderDetailHeader {provider} {tr} {locale} combos={store.combos} stats={stats} onBack={onBack} onToggle={store.toggleProvider} onEdit={() => (store.configDialogOpen = true)} onManageKeys={() => onManageKeys(provider)} onManageAccounts={() => (activeTab = 'accounts')} onDelete={() => onDelete(provider)} {onNavigateToCombo} />
<ProviderConfigDialog bind:open={store.configDialogOpen} {provider} {tr} onClose={() => (store.configDialogOpen = false)} onProviderUpdated={onProviderUpdated} />

