<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Dialog from "../../components/ui/Dialog.svelte";
  import StatsCard from "../../components/ui/StatsCard.svelte";
  import { onDestroy, onMount } from 'svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import Input from '../../components/ui/Input.svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { providerLogo } from '../../lib/provider-logo';
  import ProviderDetailsPage from './ProviderDetailsPage.svelte';
  import ProviderPresetSetupDialog from './ProviderPresetSetupDialog.svelte';
  import ProviderCreateDialog from './ProviderCreateDialog.svelte';
  import { createProvidersStore, type ConnectionState } from './providers.store.svelte';

  interface Props {
    tr: Translate;
    locale: Locale;
    onConnectionChange: (state: ConnectionState) => void;
    onProviderCountChange: (count: number) => void;
  }
  let { tr, locale, onConnectionChange, onProviderCountChange }: Props = $props();

  const store = createProvidersStore(() => tr, (next) => onConnectionChange(next), (count) => onProviderCountChange(count));
  const providerLogoSrc = (provider: (typeof store.providers)[number]) => providerLogo(provider.logo_url, provider.adapter_id, provider.id, provider.name);
  let disposeMount = () => {};
  onMount(() => { disposeMount = store.mount(); });
  onDestroy(() => { disposeMount(); store.dispose(); });
</script>

<div class="providers-view">
{#if store.detailLive}
  <ProviderDetailsPage
    provider={store.detailLive}
    {tr}
    {locale}
    onBack={() => store.closeDetail()}
    onManageKeys={(provider) => void store.openKeys(provider)}
    onProviderChanged={() => void store.load()}
    onProviderUpdated={(updated) => { store.providers = store.providers.map((p) => (p.id === updated.id ? updated : p)); }}
    onDelete={(provider) => store.openDelete(provider)}
  />
{:else}
<div class="page-heading">
  <div class="heading-copy">
    <h1>{tr('Providers')}</h1>
    <p>{tr('Manage upstream AI providers, credentials, and synced models.')}</p>
  </div>
  <div class="heading-actions">
    <Button class="action-button primary" type="button" onclick={() => store.openCustomProvider()}>
      <span class="button-icon"><svg class="icon"><use href="#i-plus" /></svg></span>
      <span class="button-label">{tr('Add a custom provider')}</span>
    </Button>
    <Button class="action-button" type="button" onclick={() => void store.runAllTests()} disabled={store.testRunning}>
      <span class="button-icon"><svg class="icon"><use href="#i-zap" /></svg></span>
      <span class="button-label">{tr('Test all')}</span>
    </Button>
    <Button variant="secondary" class="action-button" type="button" disabled={store.reloadingPresets} title={tr('Reload ~/.exoroute/providers.yaml')} onclick={() => void store.handleReloadProviderPresets()}>
      <span class="button-label">{store.reloadingPresets ? tr('Reloading…') : tr('Reload YAML')}</span>
    </Button>
  </div>
</div>

{#if store.errorMessage}
  <section class="course-card surface" aria-label={tr('Load error')}>
    <div class="card-title-row"><h2>{tr('Could not load providers')}</h2></div>
    <p class="card-subtitle">{store.errorMessage}</p>
    <div class="modal-actions">
      <Button class="page-action primary disabled:opacity-55 disabled:cursor-default" type="button" onclick={() => void store.load()}>{tr('Retry')}</Button>
    </div>
  </section>
{:else if store.loading}
  <section
    class="grid min-h-0 grid-cols-[repeat(4,minmax(0,1fr))] gap-[2%] max-[680px]:grid-cols-[repeat(2,minmax(0,1fr))] max-[680px]:gap-[8px]"
    aria-label={tr('Loading')}
  >
    {#each [0, 1, 2, 3] as i (i)}<StatsCard skeleton />{/each}
  </section>
{:else}
  <div class="page-surface">
    <section
      class="grid min-h-0 grid-cols-[repeat(4,minmax(0,1fr))] gap-[2%] max-[680px]:grid-cols-[repeat(2,minmax(0,1fr))] max-[680px]:gap-[8px]"
      aria-label={tr('Provider overview')}
    >
      <StatsCard eyebrow={tr('Network')} value={store.providers.length} title={tr('Total Providers')} trend={tr('{enabled} enabled, {disabled} disabled', { enabled: store.enabledCount, disabled: store.providers.length - store.enabledCount })} />
      <StatsCard eyebrow={tr('Network')} badge={{ tone: 'dot', text: String(store.enabledCount) }} value={store.enabledCount} title={tr('Enabled')} trend={tr('Serving live traffic')} />
      <StatsCard eyebrow={tr('Keys')} value={store.totalKeys} title={tr('Credentials')} trend={tr('Across {count} providers', { count: store.providers.filter((p) => (p.api_key_count ?? 0) > 0).length })} />
      <StatsCard eyebrow={tr('Routing')} value={store.totalModels} title={tr('Synced Models')} trend={store.keylessCount ? tr('{count} enabled without keys', { count: store.keylessCount }) : tr('All enabled providers have keys')} />
    </section>

    <section class="course-card surface" aria-labelledby="providers-heading">
      <div class="card-title-row">
        <h2 id="providers-heading">{tr('Providers')}</h2>
        <Button class="mini-add" type="button" onclick={() => void store.load()} disabled={store.loading}>
          <svg class="icon"><use href="#i-refresh" /></svg>
          {tr('Refresh current page')}
        </Button>
      </div>
      <p class="card-subtitle">{tr('{providers} providers · {enabled} enabled · {keys} credentials', { providers: store.providers.length, enabled: store.enabledCount, keys: store.totalKeys })}</p>
      <div class="page-toolbar provider-toolbar mt-3 items-center">
        <Input class="w-[min(280px,100%)] flex-[1_1_200px]" type="search" placeholder={tr('Search providers...')} aria-label={tr('Search providers')} bind:value={store.search} />
        <SelectOptions
          class="prov-select"
         
          bind:value={store.statusFilter}
          items={[{ label: tr('All statuses'), value: 'all' }, { label: tr('Enabled'), value: 'enabled' }, { label: tr('Disabled'), value: 'disabled' }]}
        display={{ ariaLabel: tr('Filter by status') }} />
      </div>
      <div class="grid gap-[18px] mt-[16px]" aria-live="polite">
        {#each store.providerGroups as group (group.key)}
          {#if group.items.length}
            <section class="provider-group">
              <h3 class="flex items-center gap-[7px] m-0 mb-[8px] text-muted text-xs font-medium uppercase tracking-wider">
                {group.label}
                <span class="rounded-full bg-surface-sunken px-1.5 py-0.5 text-[11px] text-muted font-medium leading-none">{group.items.length}</span>
              </h3>
              <div class="course-list mt-3! grid! grid-cols-[repeat(auto-fill,minmax(min(100%,360px),1fr))]! content-start! gap-3!">
                {#each group.items as entry (entry.key)}
                  {@const { preset, provider } = entry}
                  {@const logo = providerLogo(provider?.logo_url ?? preset.default_logo_url, preset.adapter_id, provider?.id ?? preset.id, provider?.name ?? preset.name)}
                  {#if provider}
                    <!-- Existing records open the detail page; the trailing hint stays the single action. -->
                    <article class="course-row min-h-[88px]! gap-3! rounded-[11px]! border! border-line! bg-surface! p-0! cursor-pointer!" data-status={provider.enabled ? 'enabled' : 'disabled'}>
                      <Button class="provider-row-trigger group flex w-full min-w-0 items-center gap-3 rounded-[inherit] border-0 bg-transparent p-[13px] text-left text-inherit cursor-pointer focus-visible:outline-2 focus-visible:outline-[color-mix(in_srgb,var(--accent)_55%,var(--surface))] focus-visible:outline-offset-[-2px] [&_.course-copy]:grid [&_.course-copy]:gap-0.5 [&_.course-copy]:min-w-0 max-nav:flex-wrap max-nav:[&_.course-copy]:flex-[1_1_calc(100%-60px)] max-nav:[&_.status]:order-3 max-nav:[&>div]:order-4 max-nav:[&>div]:ms-auto" type="button" aria-label={tr('Open {name} details', { name: provider.name })} onclick={() => store.openDetail(provider)}>
                        <span class="course-icon provider-logo">
                          {#if logo}<img src={logo} alt="" aria-hidden="true" />{:else}<svg class="icon"><use href="#i-zap" /></svg>{/if}
                        </span>
                        <span class="course-copy">
                          <strong>{provider.name}</strong>
                          <span class="tabular-nums">{store.fmtKeys(provider)} · {provider.model_count ?? 0} {tr('models')}</span>
                        </span>
                        {#if provider.enabled && !(provider.api_key_count ?? 0)}
                          <span class="status pending">{tr('No keys')}</span>
                        {:else}
                          <span class="status {provider.enabled ? 'complete' : 'pending'}">{provider.enabled ? tr('Enabled') : tr('Disabled')}</span>
                        {/if}
                        <span class="grid w-[22px] h-[22px] shrink-0 place-items-center rounded-full bg-surface-sunken text-text-dim group-hover:bg-accent group-hover:text-accent-contrast" aria-hidden="true"><svg class="icon w-[12px] h-[12px]"><use href="#i-arrow-right" /></svg></span>
                      </Button>
                    </article>
                  {:else}
                    <!-- A catalog preset is a single click target, like an existing provider. -->
                    <article class="course-row min-h-[88px]! gap-3! rounded-[11px]! border! border-line! bg-surface! p-0! cursor-pointer!">
                      <Button class="provider-row-trigger group flex w-full min-w-0 items-center gap-3 rounded-[inherit] border-0 bg-transparent p-[13px] text-left text-inherit cursor-pointer focus-visible:outline-2 focus-visible:outline-[color-mix(in_srgb,var(--accent)_55%,var(--surface))] focus-visible:outline-offset-[-2px] [&_.course-copy]:grid [&_.course-copy]:gap-0.5 [&_.course-copy]:min-w-0 max-nav:flex-wrap max-nav:[&_.course-copy]:flex-[1_1_calc(100%-60px)] max-nav:[&_.status]:order-3 max-nav:[&>div]:order-4 max-nav:[&>div]:ms-auto" type="button" aria-label={preset.default_base_url?.trim() ? tr('Create {name}', { name: preset.name }) : tr('Set up {name}', { name: preset.name })} disabled={store.creatingPresetId !== null} onclick={() => void store.providerPreset(preset.id)}>
                        <span class="course-icon provider-logo">
                          {#if logo}<img src={logo} alt="" aria-hidden="true" />{:else}<svg class="icon"><use href="#i-zap" /></svg>{/if}
                        </span>
                        <span class="course-copy">
                          <strong>{preset.name}</strong>
                        </span>
                        {#if store.creatingPresetId === preset.id}
                          <span class="status progress">{tr('Creating…')}</span>
                        {:else}
                          <span class="grid w-[22px] h-[22px] shrink-0 place-items-center rounded-full bg-surface-sunken text-text-dim group-hover:bg-accent group-hover:text-accent-contrast" aria-hidden="true"><svg class="icon w-[12px] h-[12px]"><use href="#i-arrow-right" /></svg></span>
                        {/if}
                      </Button>
                    </article>
                  {/if}
                {/each}
              </div>
            </section>
          {/if}
        {/each}
        {#if !store.filteredProviders.length}
          <div class="empty-state">{tr('No providers match the current filters.')}</div>
        {/if}
      </div>
    </section>
  </div>
{/if}
{/if}
</div>

{#if store.createDialogOpen}
  <ProviderCreateDialog
    bind:open={store.createDialogOpen}
    presets={store.presets}
    {tr}
    onSaved={(providerId) => { store.createDialogOpen = false; void store.finishPresetSetup(providerId); }}
  />
{/if}

{#if store.setupPreset}
  <ProviderPresetSetupDialog
    bind:open={store.setupDialogOpen}
    preset={store.setupPreset}
    {tr}
    onClose={() => { store.setupPresetId = null; }}
    onCreated={(providerId) => { store.setupPresetId = null; store.setupDialogOpen = false; void store.finishPresetSetup(providerId); }}
  />
{/if}


<!-- Manage API keys -->
<Dialog copy={{ title: tr('API keys'), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.keysOpen} variant='wide'>
  <p class="modal-description">{tr('Credentials for')} <strong>{store.keysProvider?.name ?? tr('provider')}</strong>.</p>
    <div class="grid max-h-60 gap-2 overflow-y-auto">
      {#if store.keysLoading}
        <p class="card-subtitle" style="padding:12px 4px">{tr('Loading keys…')}</p>
      {:else if store.keys.length === 0}
        <p class="card-subtitle" style="padding:12px 4px">{tr('No keys configured.')}</p>
      {:else}
        {#each store.keys as key (key.id)}
          <div class="flex items-center justify-between gap-2.5 rounded-[11px] border border-line bg-db-tint px-3 py-[9px] [&_code]:text-ink! [&_code]:text-meta!">
            <div class="course-copy">
              <strong>{key.name || tr('Unnamed key')}</strong>
              <span>{key.enabled ? (key.invalid ? tr('marked invalid') : tr('healthy')) : tr('disabled')} · {store.fmtLastUsed(key)}</span>
            </div>
            <div class="flex gap-1.5">
              <Button class="icon-action danger" type="button" title={tr('Remove key')} onclick={() => store.removeKey(key)}><svg class="icon"><use href="#i-trash" /></svg></Button>
            </div>
          </div>
        {/each}
      {/if}
    </div>
    <form class="flex gap-2 [&_input]:flex-1" onsubmit={(e) => { e.preventDefault(); void store.addKey(); }}>
      <Input bind:value={store.newKey} type="password" placeholder={tr('Paste a new API key…')} autocomplete="off" />
      <Button class="page-action primary disabled:opacity-55 disabled:cursor-default" type="submit" disabled={store.keyBusy || !store.newKey.trim()}>{store.keyBusy ? tr('Testing…') : tr('Add key')}</Button>
    </form>
    <div class="modal-actions">
      <Button class="page-action" type="button" data-close-modal onclick={() => (store.keysOpen = false)}>{tr('Close')}</Button>
    </div>
  </Dialog>

<!-- Delete confirm -->
<Dialog copy={{ title: tr('Delete provider?'), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.deleteOpen}>
  <p class="modal-description">{tr('This removes {name} and its credentials. Combos referencing it will lose that target.', { name: store.deleteTarget?.name ?? tr('the provider') })}</p>
  <div class="modal-actions">
    <Button class="page-action disabled:opacity-55 disabled:cursor-default" type="button" data-close-modal onclick={() => (store.deleteOpen = false)}>{tr('Cancel')}</Button>
      <Button class="page-action danger" type="button" onclick={() => void store.confirmDelete()} disabled={store.deleteBusy}>{store.deleteBusy ? tr('Deleting…') : tr('Delete provider')}</Button>
    </div>
  </Dialog>

<!-- Test all results -->
<Dialog copy={{ title: tr('Connection test'), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.testOpen}>
  <p class="modal-description">{tr('Test all')}</p>
    <div class="grid gap-[8px]">
      {#each store.testRows as row (row.id)}
        <div
          class="flex items-center justify-between rounded-[11px] border border-line bg-db-tint px-[13px] py-[10px] text-dash-body"
          data-state={row.state}
        >
          <span class="text-ink font-medium">{row.name}</span>
          <span
            class="text-muted text-meta [[data-state=ok]_&]:text-db-success [[data-state=fail]_&]:text-db-danger [[data-state=ok]_&]:font-semibold [[data-state=fail]_&]:font-semibold [[data-state=pending]_&]:after:content-[''] [[data-state=pending]_&]:after:inline-block [[data-state=pending]_&]:after:w-[10px] [[data-state=pending]_&]:after:h-[10px] [[data-state=pending]_&]:after:ml-[6px] [[data-state=pending]_&]:after:rounded-full [[data-state=pending]_&]:after:border-2 [[data-state=pending]_&]:after:border-text-dim [[data-state=pending]_&]:after:border-t-accent [[data-state=pending]_&]:after:animate-spin [[data-state=pending]_&]:after:[vertical-align:-1px]"
          >{row.detail}</span>
        </div>
      {/each}
    </div>
    <div class="modal-actions">
      <Button class="page-action" type="button" data-close-modal onclick={() => (store.testOpen = false)}>{tr('Close')}</Button>
      <Button class="page-action primary disabled:opacity-55 disabled:cursor-default" type="button" onclick={() => void store.runAllTests()} disabled={store.testRunning}>{store.testRunning ? tr('Running…') : tr('Run again')}</Button>
    </div>
  </Dialog>
