<script lang="ts">
  import { AlertTriangle } from '@lucide/svelte';
  import { onDestroy, onMount } from 'svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import type { Provider } from '../../lib/types';
  import ProviderDetailHeader from './ProviderDetailHeader.svelte';
  import ProviderConfigDialog from './ProviderConfigDialog.svelte';
  import ProviderKeysCard from './ProviderKeysCard.svelte';
  import ProviderModelCatalog from './ProviderModelCatalog.svelte';
  import ProviderModelRouting from './ProviderModelRouting.svelte';
  import { createProviderDetailStore } from './provider-detail.store.svelte';
  import './provider-detail-v2.css';

  interface Props { provider: Provider; tr: Translate; locale: Locale; onBack: () => void; onManageKeys: (provider: Provider) => void; onProviderChanged: () => void; onProviderUpdated: (provider: Provider) => void; onDelete: (provider: Provider) => void; onNavigateToCombo?: (id: string) => void }
  let { provider, tr, locale, onBack, onManageKeys, onProviderChanged, onProviderUpdated, onDelete, onNavigateToCombo = () => {} }: Props = $props();
  const store = createProviderDetailStore(() => tr, () => provider, () => onProviderChanged(), (updated) => onProviderUpdated(updated));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncProvider(); });

  type DetailTab = 'overview' | 'keys' | 'models' | 'routing';
  const tabs: DetailTab[] = ['overview', 'keys', 'models', 'routing'];
  const tabLabels: Record<DetailTab, string> = { overview: 'Overview', keys: 'API keys', models: 'Models', routing: 'Routing' };
  let activeTab = $state<DetailTab>('overview');
</script>

<div class="stack" style="gap:18px">
  <ProviderDetailHeader {provider} {tr} {locale} combos={store.combos} stats={store.providerStats} onBack={onBack} onToggle={store.toggleProvider} onEdit={() => (store.configDialogOpen = true)} onManageKeys={() => onManageKeys(provider)} onDelete={() => onDelete(provider)} {onNavigateToCombo} />

  {#if store.isFreebuff}<div class="banner banner--warn" role="alert"><div class="banner-body"><strong>{tr('Account Ban Risk Warning')}</strong><p>{tr('Using Freebuff with a CodeBuff auth token carries a high risk of upstream account suspension or ban. Session rejections (such as HTTP 409) often indicate provider restrictions. We strongly recommend using secondary or disposable accounts.')}</p></div></div>{/if}

  <div class="tabs-bar">
    <div class="tabs" role="tablist" aria-label={tr('Provider details')}>
      {#each tabs as tab (tab)}<button class="tab" type="button" role="tab" aria-selected={activeTab === tab} onclick={() => (activeTab = tab)}>{tr(tabLabels[tab])}</button>{/each}
    </div>
  </div>

  <div class="tab-panel">
    {#if activeTab === 'overview'}
      {#if store.isOAuthProvider && store.authPanel?.oauth && store.authPanel.accounts}{@const OAuthPanel = store.authPanel.oauth}{@const AccountsPanel = store.authPanel.accounts}<section class="panel surface--pad"><OAuthPanel providerId={provider.id} providerAdapterId={provider.adapter_id} providerName={provider.name} open={true} {tr} onConnected={store.handleAuthConnected} /><AccountsPanel providerId={provider.id} providerName={provider.name} {tr} {locale} refreshToken={store.accountRefresh} onChanged={onProviderChanged} /></section>{/if}
      <section class="panel surface--pad"><ProviderModelCatalog {provider} open={true} {tr} onProviderChanged={onProviderChanged} /></section>
    {:else if activeTab === 'keys'}
      {#if provider.capabilities?.api_keys === true}<section class="panel surface--pad"><ProviderKeysCard {provider} {tr} {locale} refreshToken={store.keysRefresh} onProviderChanged={store.handleProviderChanged} onAddKey={() => onManageKeys(provider)} /></section>{:else}<p class="empty">{tr('No keys configured.')}</p>{/if}
    {:else if activeTab === 'models'}
      <section class="panel surface--pad"><ProviderModelCatalog {provider} open={true} {tr} onProviderChanged={onProviderChanged} /></section>
    {:else if store.showModelRouting}
      <section class="panel surface--pad"><ProviderModelRouting {provider} {tr} /></section>
    {/if}
  </div>
</div>

<ProviderConfigDialog bind:open={store.configDialogOpen} {provider} {tr} onClose={() => (store.configDialogOpen = false)} onProviderUpdated={onProviderUpdated} />
