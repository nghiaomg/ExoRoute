<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import type { DashboardPageRoute } from '../../lib/navigation';
  import Button from '../../components/ui/Button.svelte';
  import ProviderDeleteDialog from './ProviderDeleteDialog.svelte';
  import ProviderDetailsPage from './ProviderDetailsPage.svelte';
  import ProviderKeysDialog from './ProviderKeysDialog.svelte';
  import { createProvidersStore } from './providers.store.svelte';

  interface Props { tr: Translate; locale: Locale; page: DashboardPageRoute; onNavigate: (page: DashboardPageRoute) => void }
  let { tr, locale, page, onNavigate }: Props = $props();
  const id = $derived(String(page).slice('provider-detail:'.length));
  const store = createProvidersStore(() => tr, () => {}, () => {}, (providerId) => onNavigate(`provider-detail:${providerId}`));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  $effect(() => { store.detailProviderId = id; });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

{#if store.loading && !store.detailLive}
  <div class="grid gap-px overflow-hidden rounded-[10px] border border-[var(--rule)] bg-line sm:grid-cols-2 xl:grid-cols-4" aria-label={tr('Loading')}>{#each Array(4) as _, i (i)}<div class="min-w-0 bg-surface px-5 py-[18px]"><dt class="text-[13px] text-muted">{tr('Loading')}</dt><dd class="mt-1.5 text-[26px] font-semibold text-muted">—</dd></div>{/each}</div>
{:else if !store.detailLive}
  <div class="grid justify-items-center gap-1.5 px-4 py-[34px] text-center text-muted">
    <strong class="text-sm text-ink">{tr('Provider not found')}</strong>
    <p class="max-w-[46ch] text-xs leading-normal">{tr('The provider in this path does not exist or was deleted.')}</p>
    <Button variant="primary" type="button" class="mt-2" onclick={() => onNavigate('providers')}>{tr('Back to providers')}</Button>
  </div>
{:else}
  {#key store.detailLive.id}
  <ProviderDetailsPage
    provider={store.detailLive}
    {tr}
    {locale}
    onBack={() => onNavigate('providers')}
    onManageKeys={(provider) => store.openKeys(provider)}
    onProviderChanged={() => void store.load()}
    onProviderUpdated={(updated) => { store.providers = store.providers.map((p) => (p.id === updated.id ? updated : p)); }}
    onDelete={(provider) => store.openDelete(provider)}
    onNavigateToCombo={(comboId) => onNavigate('combos')}
  />
  {/key}
{/if}

<ProviderKeysDialog {tr} {store} />
<ProviderDeleteDialog {tr} {store} />

