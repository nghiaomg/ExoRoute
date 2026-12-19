<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import type { DashboardPageRoute } from '../../lib/navigation';
  import ProviderDeleteDialog from './ProviderDeleteDialog.svelte';
  import ProviderDetailsPage from './ProviderDetailsPage.svelte';
  import ProviderKeysDialog from './ProviderKeysDialog.svelte';
  import { createProvidersStore } from './providers.store.svelte';

  interface Props { tr: Translate; locale: Locale; page: DashboardPageRoute; onNavigate: (page: DashboardPageRoute) => void }
  let { tr, locale, page, onNavigate }: Props = $props();
  const id = $derived(String(page).slice('provider-detail:'.length));
  const store = createProvidersStore(() => tr, () => {}, () => {}, (providerId) => onNavigate(`provider-detail:${providerId}`));
  let unmount = () => {};
  onMount(() => { store.detailProviderId = id; unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

{#if store.loading && !store.detailLive}
  <div class="metrics" aria-label={tr('Loading')}>{#each Array(4) as _, i (i)}<div class="metric"><dt>{tr('Loading')}</dt><dd>—</dd></div>{/each}</div>
{:else if !store.detailLive}
  <div class="empty-state"><strong>{tr('Provider not found')}</strong><p>{tr('The provider in this path does not exist or was deleted.')}</p><button class="btn btn--solid" type="button" onclick={() => onNavigate('providers')}>{tr('Back to providers')}</button></div>
{:else}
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
{/if}

<ProviderKeysDialog {tr} {store} />
<ProviderDeleteDialog {tr} {store} />
