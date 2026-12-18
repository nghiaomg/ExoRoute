<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import ProviderDetailsPage from './ProviderDetailsPage.svelte';
  import ProviderPresetSetupDialog from './ProviderPresetSetupDialog.svelte';
  import ProviderCreateDialog from './ProviderCreateDialog.svelte';
  import { createProvidersStore, type ConnectionState } from './providers.store.svelte';

  interface Props { tr: Translate; locale: Locale; onConnectionChange: (state: ConnectionState) => void; onProviderCountChange: (count: number) => void }
  let { tr, locale, onConnectionChange, onProviderCountChange }: Props = $props();
  const store = createProvidersStore(() => tr, (next) => onConnectionChange(next), (count) => onProviderCountChange(count));
  let disposeMount = () => {};
  onMount(() => { disposeMount = store.mount(); });
  onDestroy(() => { disposeMount(); store.dispose(); });
</script>

{#if store.detailLive}
  <ProviderDetailsPage provider={store.detailLive} {tr} {locale} onBack={() => store.closeDetail()} onManageKeys={(provider) => void store.openKeys(provider)} onProviderChanged={() => void store.load()} onProviderUpdated={(updated) => { store.providers = store.providers.map((p) => (p.id === updated.id ? updated : p)); }} onDelete={(provider) => store.openDelete(provider)} />
{:else}
  <div class="page-head">
    <div><h1>{tr('Providers')}</h1><p class="lede">{tr('Manage upstream AI providers, credentials, and synced models.')}</p></div>
    <div class="actions">
      <button class="btn" type="button" onclick={() => void store.runAllTests()} disabled={store.testRunning}>{tr('Test all')}</button>
      <button class="btn" type="button" disabled={store.reloadingPresets} onclick={() => void store.handleReloadProviderPresets()}>{store.reloadingPresets ? tr('Reloading…') : tr('Reload YAML')}</button>
      <button class="btn btn--solid" type="button" onclick={() => store.openCustomProvider()}>{tr('Add a custom provider')}</button>
    </div>
  </div>

  {#if store.errorMessage}
    <div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{tr('Could not load providers')}</strong><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onclick={() => void store.load()}>{tr('Retry')}</button></div>
  {:else if store.loading}
    <div class="metrics" aria-label={tr('Loading')}>{#each Array(4) as _, i (i)}<div class="metric"><dt>{tr('Loading')}</dt><dd>—</dd></div>{/each}</div>
  {:else}
    <dl class="metrics">
      <div class="metric"><dt>{tr('Total Providers')}</dt><dd>{store.providers.length}</dd></div>
      <div class="metric"><dt>{tr('Enabled')}</dt><dd>{store.enabledCount}</dd></div>
      <div class="metric"><dt>{tr('Credentials')}</dt><dd>{store.totalKeys}</dd></div>
      <div class="metric"><dt>{tr('Synced Models')}</dt><dd>{store.totalModels}</dd></div>
    </dl>
    <section class="panel">
      <div class="sec-head"><div><h2>{tr('Providers')}</h2><p>{tr('{providers} providers · {enabled} enabled · {keys} credentials', { providers: store.providers.length, enabled: store.enabledCount, keys: store.totalKeys })}</p></div><button class="btn btn--sm" type="button" onclick={() => void store.load()}>{tr('Refresh current page')}</button></div>
      <div class="filters">
        <input class="input field--inline" type="search" placeholder={tr('Search providers...')} aria-label={tr('Search providers')} bind:value={store.search} />
        <select class="select" bind:value={store.statusFilter} aria-label={tr('Filter by status')}><option value="all">{tr('All statuses')}</option><option value="enabled">{tr('Enabled')}</option><option value="disabled">{tr('Disabled')}</option></select>
      </div>
      {#each store.providerGroups as group (group.key)}
        {#if group.items.length}
          <section class="panel">
            <div class="sec-head"><div><h3>{group.label}</h3></div><span class="badge">{group.items.length}</span></div>
            <div class="grid-3">
              {#each group.items as entry (entry.key)}
                {@const { preset, provider } = entry}
                <article class="card">
                  <div class="card-head"><div class="card-title">{provider?.name ?? preset.name}</div>{#if provider}<span class="badge {provider.enabled ? 'badge--ok' : 'badge--off'}">{provider.enabled ? tr('Enabled') : tr('Disabled')}</span>{/if}</div>
                  <p class="card-sub">{provider ? `${store.fmtKeys(provider)} · ${provider.model_count ?? 0} ${tr('models')}` : preset.name}</p>
                  <div class="card-actions">
                    {#if provider}<button class="btn btn--sm" type="button" onclick={() => store.openDetail(provider)}>{tr('Open {name} details', { name: provider.name })}</button>{:else}<button class="btn btn--sm" type="button" disabled={store.creatingPresetId !== null} onclick={() => void store.providerPreset(preset.id)}>{store.creatingPresetId === preset.id ? tr('Creating…') : preset.default_base_url?.trim() ? tr('Create {name}', { name: preset.name }) : tr('Set up {name}', { name: preset.name })}</button>{/if}
                  </div>
                </article>
              {/each}
            </div>
          </section>
        {/if}
      {/each}
      {#if !store.filteredProviders.length}<p class="empty">{tr('No providers match the current filters.')}</p>{/if}
    </section>
  {/if}
{/if}

{#if store.createDialogOpen}<ProviderCreateDialog bind:open={store.createDialogOpen} presets={store.presets} {tr} onSaved={(providerId) => { store.createDialogOpen = false; void store.finishPresetSetup(providerId); }} />{/if}
{#if store.setupPreset}<ProviderPresetSetupDialog bind:open={store.setupDialogOpen} preset={store.setupPreset} {tr} onClose={() => { store.setupPresetId = null; }} onCreated={(providerId) => { store.setupPresetId = null; store.setupDialogOpen = false; void store.finishPresetSetup(providerId); }} />{/if}

<dialog class="modal" open={store.keysOpen} onclose={() => (store.keysOpen = false)}>
  <div class="modal-head"><div><h2>{tr('API keys')}</h2><p>{tr('Credentials for')} {store.keysProvider?.name ?? tr('provider')}</p></div></div>
  <div class="modal-body">
    {#if store.keysLoading}<p class="form-note">{tr('Loading keys…')}</p>{:else if store.keys.length === 0}<p class="form-note">{tr('No keys configured.')}</p>{:else}
      {#each store.keys as key (key.id)}<div class="card"><div class="card-head"><div class="card-title">{key.name || tr('Unnamed key')}</div><button class="btn btn--sm btn--danger" type="button" title={tr('Remove key')} onclick={() => store.removeKey(key)}>×</button></div><p class="card-sub">{key.enabled ? (key.invalid ? tr('marked invalid') : tr('healthy')) : tr('disabled')} · {store.fmtLastUsed(key)}</p></div>{/each}
    {/if}
    <form onsubmit={(event) => { event.preventDefault(); void store.addKey(); }}><label class="field"><span>{tr('Paste a new API key…')}</span><input class="input" type="password" bind:value={store.newKey} autocomplete="off" /></label><button class="btn btn--solid" type="submit" disabled={store.keyBusy || !store.newKey.trim()}>{store.keyBusy ? tr('Testing…') : tr('Add key')}</button></form>
  </div>
  <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.keysOpen = false)}>{tr('Close')}</button></div>
</dialog>

<dialog class="modal" open={store.deleteOpen} onclose={() => (store.deleteOpen = false)}>
  <div class="modal-head"><div><h2>{tr('Delete provider?')}</h2><p>{tr('This removes {name} and its credentials. Combos referencing it will lose that target.', { name: store.deleteTarget?.name ?? tr('the provider') })}</p></div></div>
  <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.deleteOpen = false)}>{tr('Cancel')}</button><button class="btn btn--danger" type="button" onclick={() => void store.confirmDelete()} disabled={store.deleteBusy}>{store.deleteBusy ? tr('Deleting…') : tr('Delete provider')}</button></div>
</dialog>

<dialog class="modal modal--drawer" open={store.testOpen} onclose={() => (store.testOpen = false)}>
  <div class="modal-head"><div><h2>{tr('Connection test')}</h2><p>{tr('Test all')}</p></div></div>
  <div class="modal-body">{#each store.testRows as row (row.id)}<div class="card"><div class="card-head"><div class="card-title">{row.name}</div><span class="status {row.state === 'ok' ? 'status--ok' : row.state === 'fail' ? 'status--fail' : ''}">{row.detail}</span></div></div>{/each}</div>
  <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.testOpen = false)}>{tr('Close')}</button><button class="btn btn--solid" type="button" onclick={() => void store.runAllTests()} disabled={store.testRunning}>{store.testRunning ? tr('Running…') : tr('Run again')}</button></div>
</dialog>
