<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import '../../styles/feature-fixes.css';
  import { formatCount, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import { labelProtocol } from '../../lib/labels';
  import type { Provider } from '../../lib/types';
  import ProviderDetailsPage from './ProviderDetailsPage.svelte';
  import ProviderPresetSetupDialog from './ProviderPresetSetupDialog.svelte';
  import ProviderCreateDialog from './ProviderCreateDialog.svelte';
  import ProviderAvatar from './ProviderAvatar.svelte';
  import { CATEGORY_LABEL_KEYS, CATEGORY_ORDER, presetCategory, type ProviderCatalogEntry, type ProviderSort } from './providers.catalog';
  import { createProvidersStore, type ConnectionState } from './providers.store.svelte';

  interface Props { tr: Translate; locale: Locale; onConnectionChange: (state: ConnectionState) => void; onProviderCountChange: (count: number) => void }
  let { tr, locale, onConnectionChange, onProviderCountChange }: Props = $props();
  const store = createProvidersStore(() => tr, (next) => onConnectionChange(next), (count) => onProviderCountChange(count));
  let disposeMount = () => {};
  onMount(() => { disposeMount = store.mount(); });
  onDestroy(() => { disposeMount(); store.dispose(); });

  function categoryLabel(entry: ProviderCatalogEntry): string {
    return tr(CATEGORY_LABEL_KEYS[presetCategory(entry.preset)]);
  }
  function protocolLabel(entry: ProviderCatalogEntry): string {
    return labelProtocol(String(entry.provider?.preferred_protocol ?? entry.preset.default_preferred_protocol), tr);
  }
  function statusOf(provider: Provider): { label: string; badge: string; status: string } {
    if (!provider.enabled) return { label: tr('Paused'), badge: 'badge--off', status: '' };
    if ((provider.invalid_api_key_count ?? 0) > 0) return { label: tr('Invalid'), badge: 'badge--fail', status: 'status--fail' };
    return { label: tr('Enabled'), badge: 'badge--ok', status: 'status--ok' };
  }
  function errorClass(rate: number): string {
    return rate >= 3 ? 'code--fail' : rate >= 1 ? 'code--warn' : 'code--ok';
  }
  function stopAnd(action: () => void): (event: MouseEvent) => void {
    return (event) => { event.stopPropagation(); action(); };
  }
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
    <dl class="metrics" aria-label={tr('Loading')}>{#each Array(4) as _, i (i)}<div class="metric"><dt>{tr('Loading')}</dt><dd>—</dd></div>{/each}</dl>
  {:else}
    <dl class="metrics">
      <div class="metric"><dt>{tr('Total Providers')}</dt><dd>{store.providers.length}</dd><p class="sub">{store.enabledCount} {tr('Enabled')} · {store.invalidKeys} {tr('Invalid')}</p></div>
      <div class="metric"><dt>{tr('Credentials')}</dt><dd>{store.totalKeys}</dd><p class="sub">{store.invalidKeys} {tr('Invalid')} · {store.providers.length - store.enabledCount} {tr('Disabled')}</p></div>
      <div class="metric"><dt>{tr('Synced Models')}</dt><dd>{store.enabledModels}<small>/ {store.totalModels}</small></dd><p class="sub">{tr('Enabled')} · {tr('Providers')}</p></div>
      <div class="metric"><dt>{tr('Requests')}</dt><dd>{formatCount(store.totalRequests, locale)}</dd><p class="sub">{tr('Error rate')} {store.errorRate}%</p></div>
    </dl>
    <section class="panel">
      <div class="sec-head"><div><h2>{tr('Providers')}</h2><p>{store.providers.length} {tr('Providers')} · {store.enabledCount} {tr('Enabled')} · {store.totalKeys} {tr('Credentials')}</p></div><button class="btn btn--sm" type="button" onclick={() => void store.load()}>{tr('Refresh current page')}</button></div>
      <div class="filters">
        <label class="field field--inline" style="flex:1 1 240px">
          <span class="sr-only">{tr('Search providers')}</span>
          <input class="input" type="search" placeholder={tr('Search providers...')} bind:value={store.search} />
        </label>
        <label class="field field--inline" style="flex:0 1 170px">
          <span class="sr-only">{tr('Providers')}</span>
          <select class="select" bind:value={store.categoryFilter} aria-label={tr('Providers')}>
            <option value="all">{tr('All')}</option>
            {#each CATEGORY_ORDER as category (category)}<option value={category}>{tr(CATEGORY_LABEL_KEYS[category])}</option>{/each}
          </select>
        </label>
        <label class="field field--inline" style="flex:0 1 170px">
          <span class="sr-only">{tr('Status')}</span>
          <select class="select" bind:value={store.statusFilter} aria-label={tr('Filter by status')}>
            <option value="all">{tr('All statuses')}</option><option value="enabled">{tr('Enabled')}</option><option value="disabled">{tr('Disabled')}</option>
          </select>
        </label>
        <label class="field field--inline" style="flex:0 1 170px">
          <span class="sr-only">{tr('Sort by')}</span>
          <select class="select" value={store.sortBy} aria-label={tr('Sort by')} onchange={(event) => (store.sortBy = event.currentTarget.value as ProviderSort)}>
            <option value="priority">{tr('Priority')}</option><option value="name">{tr('Name A–Z')}</option><option value="requests">{tr('Requests')}</option><option value="latency">{tr('Latency')}</option>
          </select>
        </label>
        <div class="seg view-seg" role="group" aria-label={tr('Card view')}>
          <button type="button" aria-pressed={store.viewMode === 'cards'} onclick={() => (store.viewMode = 'cards')}>{tr('Card view')}</button>
          <button type="button" aria-pressed={store.viewMode === 'table'} onclick={() => (store.viewMode = 'table')}>{tr('Table view')}</button>
        </div>
      </div>

      {#if !store.filteredProviders.length}
        <div class="empty-state"><strong>{tr('No providers match the current filters.')}</strong><p>{tr('Try a different search, or clear the filter.')}</p><button class="btn btn--sm" type="button" onclick={() => store.clearFilters()}>{tr('Clear filters')}</button></div>
      {:else if store.viewMode === 'table'}
        <div class="table-wrap"><table>
          <thead><tr><th scope="col">{tr('Provider')}</th><th scope="col">{tr('Status')}</th><th scope="col" class="num">{tr('Credentials')}</th><th scope="col" class="num">{tr('Models')}</th><th scope="col" class="num">{tr('Requests')}</th><th scope="col" class="num">{tr('Latency')}</th><th scope="col" class="num">{tr('Error rate')}</th><th scope="col" class="num">{tr('Actions')}</th></tr></thead>
          <tbody>
            {#each store.filteredProviders as entry (entry.key)}
              {@const provider = entry.provider}
              {@const status = provider ? statusOf(provider) : null}
              {@const metric = provider ? store.metricMap.get(provider.id) : undefined}
              <tr class:data-clickable={Boolean(provider)} tabindex={provider ? 0 : undefined} onclick={provider ? () => store.openDetail(provider) : undefined} onkeydown={(event) => { if (provider && event.key === 'Enter') store.openDetail(provider); }}>
                <td>
                  <div class="td-provider">
                    <ProviderAvatar
                      name={provider?.name ?? entry.preset.name}
                      logoUrl={provider?.logo_url ?? entry.preset.default_logo_url}
                      adapterId={provider?.adapter_id ?? entry.preset.adapter_id}
                      providerId={provider?.id ?? `preset:${entry.preset.id}`}
                      className="provider-avatar--table"
                    />
                    <div style="min-width:0"><strong style="display:block;font-weight:600">{provider?.name ?? entry.preset.name}</strong><span class="mono small muted">{provider?.id ?? entry.preset.adapter_id} · {categoryLabel(entry)}</span></div>
                  </div>
                </td>
                <td>{#if status}<span class="badge {status.badge}">{status.label}</span>{:else}<span class="badge">{tr('Custom')}</span>{/if}</td>
                <td class="num">{provider?.api_key_count ?? 0}{#if provider && (provider.invalid_api_key_count ?? 0) > 0} <span class="text-fail">({provider.invalid_api_key_count})</span>{/if}</td>
                <td class="num">{provider?.model_count ?? 0}</td>
                <td class="num">{formatCount(metric?.requests ?? 0, locale)}</td>
                <td class="num">{metric?.latency ? `${formatCount(Math.round(metric.latency), locale)} ms` : '—'}</td>
                <td class="num"><span class="code {errorClass(metric?.errorRate ?? 0)}">{metric?.errorRate ?? 0}%</span></td>
                <td>
                  <div class="table-actions">
                    {#if provider}
                      <button class="btn btn--sm" type="button" onclick={stopAnd(() => void store.testProvider(provider))}>{tr('Test')}</button>
                      <button class="btn btn--sm" type="button" onclick={stopAnd(() => void store.toggleProvider(provider))}>{provider.enabled ? tr('Pause') : tr('Enable')}</button>
                      <button class="btn btn--sm btn--ghost" type="button" onclick={stopAnd(() => store.openDelete(provider))}>{tr('Delete')}</button>
                    {:else}
                      <button class="btn btn--sm" type="button" disabled={store.creatingPresetId !== null} onclick={() => void store.providerPreset(entry.preset.id)}>{store.creatingPresetId === entry.preset.id ? tr('Creating…') : entry.preset.default_base_url?.trim() ? tr('Create {name}', { name: entry.preset.name }) : tr('Set up {name}', { name: entry.preset.name })}</button>
                    {/if}
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table></div>
      {:else}
        <div class="prov-grid">
          {#each store.filteredProviders as entry (entry.key)}
            {@const provider = entry.provider}
            {@const status = provider ? statusOf(provider) : null}
            <article class="card">
              <div class="card-head">
                <div class="row">
                  <ProviderAvatar
                    name={provider?.name ?? entry.preset.name}
                    logoUrl={provider?.logo_url ?? entry.preset.default_logo_url}
                    adapterId={provider?.adapter_id ?? entry.preset.adapter_id}
                    providerId={provider?.id ?? `preset:${entry.preset.id}`}
                    className="provider-avatar--card"
                  />
                  <div style="min-width:0">
                    <h3 class="card-title"><span class="truncate">{provider?.name ?? entry.preset.name}</span></h3>
                    <p class="card-sub"><span class="mono">{provider?.id ?? entry.preset.adapter_id}</span> · {categoryLabel(entry)}</p>
                  </div>
                </div>
                {#if status}<span class="badge {status.badge}"><span class="status {status.status}" style="color:inherit"></span>{status.label}</span>{/if}
              </div>
              <div class="card-meta">
                <span class="chip">{protocolLabel(entry)}</span>
                {#if provider}
                  <span class="chip">{store.fmtKeys(provider)}{#if (provider.invalid_api_key_count ?? 0) > 0} · {provider.invalid_api_key_count} {tr('Invalid')}{/if}</span>
                  <span class="chip">{provider.model_count ?? 0} {tr('models')}</span>
                {:else}<span class="chip">{tr('Custom')}</span>{/if}
              </div>
              <div class="card-actions">
                {#if provider}
                  <button class="btn btn--sm" type="button" onclick={() => store.openDetail(provider)}>{tr('Details')}</button>
                  <button class="btn btn--sm" type="button" onclick={() => void store.testProvider(provider)}>{tr('Test')}</button>
                  <button class="btn btn--sm" type="button" onclick={() => void store.toggleProvider(provider)}>{provider.enabled ? tr('Pause') : tr('Enable')}</button>
                  <button class="btn btn--sm btn--ghost" type="button" onclick={() => store.openDelete(provider)}>{tr('Delete')}</button>
                {:else}
                  <button class="btn btn--sm" type="button" disabled={store.creatingPresetId !== null} onclick={() => void store.providerPreset(entry.preset.id)}>{store.creatingPresetId === entry.preset.id ? tr('Creating…') : entry.preset.default_base_url?.trim() ? tr('Create {name}', { name: entry.preset.name }) : tr('Set up {name}', { name: entry.preset.name })}</button>
                {/if}
              </div>
            </article>
          {/each}
        </div>
      {/if}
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
