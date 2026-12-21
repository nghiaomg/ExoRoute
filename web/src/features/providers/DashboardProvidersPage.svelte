<script lang="ts">
  import { Eye, FlaskConical, Power, Trash2 } from '@lucide/svelte';
  import { onDestroy, onMount } from 'svelte';
  import '../../styles/feature-fixes.css';
  import { formatCount, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { DashboardPageRoute } from '../../lib/navigation';
  import { labelProtocol } from '../../lib/labels';
  import { modalLayer } from '../../lib/modal-layer';
  import type { Provider } from '../../lib/types';
  import ProviderDeleteDialog from './ProviderDeleteDialog.svelte';
  import ProviderKeysDialog from './ProviderKeysDialog.svelte';
  import ProviderPresetSetupDialog from './ProviderPresetSetupDialog.svelte';
  import ProviderCreateDialog from './ProviderCreateDialog.svelte';
  import ProviderAvatar from './ProviderAvatar.svelte';
  import MobileRecordList from '../../components/ui/MobileRecordList.svelte';
  import { CATEGORY_LABEL_KEYS, CATEGORY_ORDER, presetCategory, type ProviderCatalogEntry, type ProviderSort } from './providers.catalog';
  import { createProvidersStore, type ConnectionState } from './providers.store.svelte';

  interface Props { tr: Translate; locale: Locale; onConnectionChange: (state: ConnectionState) => void; onProviderCountChange: (count: number) => void; onNavigate?: (page: DashboardPageRoute) => void }
  let { tr, locale, onConnectionChange, onProviderCountChange, onNavigate = () => {} }: Props = $props();
  const store = createProvidersStore(() => tr, (next) => onConnectionChange(next), (count) => onProviderCountChange(count), (id) => onNavigate(`provider-detail:${id}`));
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

{#snippet providerCard(entry: ProviderCatalogEntry)}
  {@const provider = entry.provider}
  {@const status = provider ? statusOf(provider) : null}
  <span class="flex min-w-0 items-center gap-2.5">
    <ProviderAvatar name={provider?.name ?? entry.preset.name} logoUrl={provider?.logo_url ?? entry.preset.default_logo_url} adapterId={provider?.adapter_id ?? entry.preset.adapter_id} providerId={provider?.id ?? `preset:${entry.preset.id}`} className="provider-avatar--card" />
    <span class="min-w-0">
      <strong class="block truncate text-[13px] font-semibold">{provider?.name ?? entry.preset.name}</strong>
      <span class="block truncate font-mono text-[11px] text-muted">{provider?.id ?? entry.preset.adapter_id} · {categoryLabel(entry)}</span>
    </span>
    {#if status}<span class="badge {status.badge}">{status.label}</span>{/if}
  </span>
  <span class="flex min-w-0 flex-wrap items-center gap-1.5">
    <span class="chip">{protocolLabel(entry)}</span>
    {#if provider}<span class="chip">{store.fmtKeys(provider)}</span><span class="chip">{provider.model_count ?? 0} {tr('models')}</span>{:else}<span class="chip">{tr('Custom')}</span>{/if}
  </span>
  {#if provider}
    <span class="flex flex-wrap items-center gap-1.5">
      <button class="btn btn--sm btn--icon" type="button" aria-label={tr('Details')} title={tr('Details')} onclick={() => store.openDetail(provider)}><Eye size={16} aria-hidden="true" /></button>
      <button class="btn btn--sm btn--icon" type="button" aria-label={tr('Test')} title={tr('Test')} onclick={() => void store.testProvider(provider)}><FlaskConical size={16} aria-hidden="true" /></button>
      <button class="btn btn--sm btn--icon btn--ghost" type="button" aria-label={tr('Delete')} title={tr('Delete')} onclick={() => store.openDelete(provider)}><Trash2 size={16} aria-hidden="true" /></button>
    </span>
  {:else}
    <button class="btn btn--sm" type="button" disabled={store.creatingPresetId !== null} onclick={() => void store.providerPreset(entry.preset.id)}>{store.creatingPresetId === entry.preset.id ? tr('Creating…') : entry.preset.default_base_url?.trim() ? tr('Create {name}', { name: entry.preset.name }) : tr('Set up {name}', { name: entry.preset.name })}</button>
  {/if}
{/snippet}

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
        <div class="empty-state max-[720px]:hidden"><strong>{tr('No providers match the current filters.')}</strong><p>{tr('Try a different search, or clear the filter.')}</p><button class="btn btn--sm" type="button" onclick={() => store.clearFilters()}>{tr('Clear filters')}</button></div>
      {:else if store.viewMode === 'table'}
        <div class="table-wrap max-[720px]:hidden"><table>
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
                      <button class="btn btn--sm btn--icon" type="button" aria-label={tr('Test')} title={tr('Test')} onclick={stopAnd(() => void store.testProvider(provider))}><FlaskConical size={16} aria-hidden="true" /></button>
                      <button class="btn btn--sm btn--icon" type="button" aria-label={tr(provider.enabled ? 'Pause' : 'Enable')} title={tr(provider.enabled ? 'Pause' : 'Enable')} onclick={stopAnd(() => void store.toggleProvider(provider))}><Power size={16} aria-hidden="true" /></button>
                      <button class="btn btn--sm btn--icon btn--ghost" type="button" aria-label={tr('Delete')} title={tr('Delete')} onclick={stopAnd(() => store.openDelete(provider))}><Trash2 size={16} aria-hidden="true" /></button>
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
        <div class="prov-grid max-[720px]:hidden">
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
                  <button class="btn btn--sm btn--icon" type="button" aria-label={tr('Details')} title={tr('Details')} onclick={() => store.openDetail(provider)}><Eye size={16} aria-hidden="true" /></button>
                  <button class="btn btn--sm btn--icon" type="button" aria-label={tr('Test')} title={tr('Test')} onclick={() => void store.testProvider(provider)}><FlaskConical size={16} aria-hidden="true" /></button>
                  <button class="btn btn--sm btn--icon" type="button" aria-label={tr(provider.enabled ? 'Pause' : 'Enable')} title={tr(provider.enabled ? 'Pause' : 'Enable')} onclick={() => void store.toggleProvider(provider)}><Power size={16} aria-hidden="true" /></button>
                  <button class="btn btn--sm btn--icon btn--ghost" type="button" aria-label={tr('Delete')} title={tr('Delete')} onclick={() => store.openDelete(provider)}><Trash2 size={16} aria-hidden="true" /></button>
                {:else}
                  <button class="btn btn--sm" type="button" disabled={store.creatingPresetId !== null} onclick={() => void store.providerPreset(entry.preset.id)}>{store.creatingPresetId === entry.preset.id ? tr('Creating…') : entry.preset.default_base_url?.trim() ? tr('Create {name}', { name: entry.preset.name }) : tr('Set up {name}', { name: entry.preset.name })}</button>
                {/if}
              </div>
            </article>
          {/each}
        </div>
      {/if}
      <div class="px-1 min-[721px]:hidden">
        <MobileRecordList items={store.filteredProviders} itemKey={(entry) => entry.key} label={tr('Providers')} emptyText={tr('No providers match the current filters.')} content={providerCard} />
      </div>
    </section>
  {/if}

{#if store.createDialogOpen}<ProviderCreateDialog bind:open={store.createDialogOpen} presets={store.presets} {tr} onSaved={(providerId) => { store.createDialogOpen = false; void store.finishPresetSetup(providerId); }} />{/if}
{#if store.setupPreset}<ProviderPresetSetupDialog bind:open={store.setupDialogOpen} preset={store.setupPreset} {tr} onClose={() => { store.setupPresetId = null; }} onCreated={(providerId) => { store.setupPresetId = null; store.setupDialogOpen = false; void store.finishPresetSetup(providerId); }} />{/if}

<ProviderKeysDialog {tr} {store} />
<ProviderDeleteDialog {tr} {store} />

<dialog class="modal modal--drawer" use:modalLayer={{ open: store.testOpen, handleDismiss: true }} onclose={() => (store.testOpen = false)}>
  <div class="modal-head"><div><h2>{tr('Connection test')}</h2><p>{tr('Test all')}</p></div></div>
  <div class="modal-body">{#each store.testRows as row (row.id)}<div class="card"><div class="card-head"><div class="card-title">{row.name}</div><span class="status {row.state === 'ok' ? 'status--ok' : row.state === 'fail' ? 'status--fail' : ''}">{row.detail}</span></div></div>{/each}</div>
  <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.testOpen = false)}>{tr('Close')}</button><button class="btn btn--solid" type="button" onclick={() => void store.runAllTests()} disabled={store.testRunning}>{store.testRunning ? tr('Running…') : tr('Run again')}</button></div>
</dialog>
