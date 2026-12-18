<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { AlertTriangle } from '@lucide/svelte';
  import type { Locale } from '../../lib/i18n';
  import { type Translate } from '../../lib/format';
  import type { Provider } from '../../lib/types';
  import ProviderDetailHeader from './ProviderDetailHeader.svelte';
  import ProviderConfigDialog from './ProviderConfigDialog.svelte';
  import ProviderKeysCard from './ProviderKeysCard.svelte';
  import ProviderModelCatalog from './ProviderModelCatalog.svelte';
  import ProviderModelRouting from './ProviderModelRouting.svelte';
  import ProviderRoutingPanel from './ProviderRoutingPanel.svelte';
  import { createProviderDetailStore } from './provider-detail.store.svelte';

  interface Props { provider: Provider; tr: Translate; locale: Locale; onBack: () => void; onManageKeys: (provider: Provider) => void; onProviderChanged: () => void; onProviderUpdated: (provider: Provider) => void; onDelete: (provider: Provider) => void; onNavigateToCombo?: (id: string) => void }
  let { provider, tr, locale, onBack, onManageKeys, onProviderChanged, onProviderUpdated, onDelete, onNavigateToCombo = () => {} }: Props = $props();
  const store = createProviderDetailStore(() => tr, () => provider, () => onProviderChanged(), (updated) => onProviderUpdated(updated));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncProvider(); });
</script>

<div class="flex w-full flex-col gap-[20px]">
  <!-- Top Navigation & Header -->
  <ProviderDetailHeader {provider} {tr} {locale} combos={store.combos} stats={store.providerStats} onBack={onBack} onToggle={store.toggleProvider} onEdit={() => (store.configDialogOpen = true)} onManageKeys={() => onManageKeys(provider)} onDelete={() => onDelete(provider)} {onNavigateToCombo} />
  {#if store.isFreebuff}
    <aside class="provider-ban-warning-banner" role="alert">
      <div class="ban-warning-icon">
        <AlertTriangle size={20} />
      </div>
      <div class="ban-warning-body">
        <strong class="ban-warning-title">{tr('Account Ban Risk Warning')}</strong>
        <p class="ban-warning-desc">
          {tr('Using Freebuff with a CodeBuff auth token carries a high risk of upstream account suspension or ban. Session rejections (such as HTTP 409) often indicate provider restrictions. We strongly recommend using secondary or disposable accounts.')}
        </p>
      </div>
    </aside>
  {/if}

  <!-- Main Body Grid -->
  <div class="grid grid-cols-[1fr] items-start gap-[20px]">
    <!-- Column: Saved Models, Credentials / Connected Accounts & Testing Bench -->
    <div class="flex min-w-0 min-h-0 flex-col gap-[20px] [&_.provider-model-list]:max-h-[min(55vh,520px)] [&_.provider-model-list]:overflow-y-auto [&_.provider-model-list]:overscroll-contain">
      {#if store.isOAuthProvider && store.authPanel?.oauth && store.authPanel.accounts}
        <section class="flex min-h-0 flex-col gap-[16px] rounded-[14px] bg-surface px-[24px] py-[22px]">
          <div class="grid gap-[12px]">
            <store.authPanel.oauth
              providerId={provider.id}
              providerAdapterId={provider.adapter_id}
              providerName={provider.name}
              open={true}
              {tr}
              onConnected={store.handleAuthConnected}
            />
            <store.authPanel.accounts
              providerId={provider.id}
              providerName={provider.name}
              {tr}
              {locale}
              refreshToken={store.accountRefresh}
              onChanged={onProviderChanged}
            />
          </div>
        </section>
      {/if}

      {#if provider.capabilities?.api_keys === true}
        <section class="flex min-h-0 flex-col gap-[16px] rounded-[14px] bg-surface px-[24px] py-[22px]">
          <ProviderKeysCard {provider} {tr} {locale} refreshToken={store.keysRefresh} onProviderChanged={store.handleProviderChanged} onAddKey={() => onManageKeys(provider)} />
        </section>
      {/if}

      <section class="flex min-h-0 flex-col gap-[16px] rounded-[14px] bg-surface px-[24px] py-[22px]">
        <ProviderModelCatalog {provider} open={true} {tr} onProviderChanged={onProviderChanged} />
      </section>

      {#if store.showModelRouting}
        <section class="flex min-h-0 flex-col gap-[16px] rounded-[14px] bg-surface px-[24px] py-[22px]">
          <ProviderModelRouting {provider} {tr} />
        </section>
      {/if}

      {#if provider.adapter_id === 'openrouter'}
        <section class="flex min-h-0 flex-col gap-[16px] rounded-[14px] bg-surface px-[24px] py-[22px]">
          <ProviderRoutingPanel {provider} {tr} />
        </section>
      {/if}
    </div>
  </div>
</div>

<ProviderConfigDialog
  bind:open={store.configDialogOpen}
  {provider}
  {tr}
  onClose={() => (store.configDialogOpen = false)}
  onProviderUpdated={onProviderUpdated}
/>
