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

  interface Props { provider: Provider; tr: Translate; locale: Locale; onBack: () => void; onManageKeys: (provider: Provider) => void; onProviderChanged: () => void; onProviderUpdated: (provider: Provider) => void; onDelete: (provider: Provider) => void; onNavigateToCombo?: (id: string) => void }
  let { provider, tr, locale, onBack, onManageKeys, onProviderChanged, onProviderUpdated, onDelete, onNavigateToCombo = () => {} }: Props = $props();
  const store = createProviderDetailStore(() => tr, () => provider, () => onProviderChanged(), (updated) => onProviderUpdated(updated));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncProvider(); });
</script>

<div class="crumbs"><button class="text-link" type="button" onclick={onBack}>{tr('Providers')}</button><span>/</span><strong>{provider.name}</strong></div>
<ProviderDetailHeader {provider} {tr} {locale} combos={store.combos} stats={store.providerStats} onBack={onBack} onToggle={store.toggleProvider} onEdit={() => (store.configDialogOpen = true)} onManageKeys={() => onManageKeys(provider)} onDelete={() => onDelete(provider)} {onNavigateToCombo} />

<div class="stack">
  {#if store.isFreebuff}<div class="banner banner--warn" role="alert"><div class="banner-body"><strong>{tr('Account Ban Risk Warning')}</strong><p>{tr('Using Freebuff with a CodeBuff auth token carries a high risk of upstream account suspension or ban. Session rejections (such as HTTP 409) often indicate provider restrictions. We strongly recommend using secondary or disposable accounts.')}</p></div></div>{/if}
  {#if store.isOAuthProvider && store.authPanel?.oauth && store.authPanel.accounts}{@const OAuthPanel = store.authPanel.oauth}{@const AccountsPanel = store.authPanel.accounts}<section class="panel surface--pad"><OAuthPanel providerId={provider.id} providerAdapterId={provider.adapter_id} providerName={provider.name} open={true} {tr} onConnected={store.handleAuthConnected} /><AccountsPanel providerId={provider.id} providerName={provider.name} {tr} {locale} refreshToken={store.accountRefresh} onChanged={onProviderChanged} /></section>{/if}
  {#if provider.capabilities?.api_keys === true}<section class="panel surface--pad"><ProviderKeysCard {provider} {tr} {locale} refreshToken={store.keysRefresh} onProviderChanged={store.handleProviderChanged} onAddKey={() => onManageKeys(provider)} /></section>{/if}
  <section class="panel surface--pad"><ProviderModelCatalog {provider} open={true} {tr} onProviderChanged={onProviderChanged} /></section>
  {#if store.showModelRouting}<section class="panel surface--pad"><ProviderModelRouting {provider} {tr} /></section>{/if}
</div>

<ProviderConfigDialog bind:open={store.configDialogOpen} {provider} {tr} onClose={() => (store.configDialogOpen = false)} onProviderUpdated={onProviderUpdated} />
