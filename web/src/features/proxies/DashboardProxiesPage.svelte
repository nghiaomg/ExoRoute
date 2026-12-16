<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Dialog from "../../components/ui/Dialog.svelte";
  import Input from '../../components/ui/Input.svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { GitBranch, Plus, RefreshCw, Save, Trash2 } from '@lucide/svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import EmptyState from '../../components/ui/EmptyState.svelte';
  import StatsCard from '../../components/ui/StatsCard.svelte';
  import type { Translate } from '../../lib/format';
  import ProxyEndpointEditor from './ProxyEndpointEditor.svelte';
  import BulkProxyImportDialog from './BulkProxyImportDialog.svelte';
  import { createProxiesStore } from './proxies.store.svelte';

  let { tr }: { tr: Translate } = $props();
  const store = createProxiesStore(() => tr);
  let bulkOpen = $state(false);
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

<div class="page-heading">
  <div class="heading-copy"><h1>{tr('Proxies')}</h1><p>{tr('Configure egress proxy groups and ordered connect fallbacks.')}</p></div>
  <div class="heading-actions">
    <BulkProxyImportDialog buttonClass="action-button" {tr} onImported={store.onBulkImported} />
    <Button class="action-button primary" type="button" onclick={store.openCreate}><span class="button-icon"><svg class="icon"><use href="#i-plus" /></svg></span><span class="button-label">{tr('Add proxy')}</span></Button>
  </div>
</div>

{#if store.error}
  <section class="course-card surface"><div class="card-title-row"><h2>{tr('Could not load proxies')}</h2></div><p class="card-subtitle">{store.error}</p><Button class="page-action" type="button" onclick={() => void store.load()}>{tr('Retry')}</Button></section>
{:else if store.loading}
  <section class="stats-grid" aria-label={tr('Loading proxies')}>
    {#each [0, 1, 2, 3] as index (index)}<StatsCard skeleton={{ height: 120 }} />{/each}
  </section>
{:else}
  <div class="page-surface">
    <section class="stats-grid grid grid-cols-4 gap-3 max-[1100px]:grid-cols-2 max-[560px]:grid-cols-1" aria-label={tr('Proxy overview')}>
      <StatsCard eyebrow={tr('Egress')} value={store.proxies.length} title={tr('Total proxies')} trend={tr('{count} endpoints configured', { count: store.endpointCount })} />
      <StatsCard eyebrow={tr('Network')} badge={{ tone: 'dot', text: String(store.enabledCount) }} value={store.enabledCount} title={tr('Enabled')} trend={tr('Serving live traffic')} />
      <StatsCard eyebrow={tr('Routing')} value={store.endpointCount} title={tr('Endpoints')} trend={tr('Across {count} proxy groups', { count: store.proxies.length })} />
      <StatsCard eyebrow={tr('Network')} value={store.providerCount} title={tr('Providers')} trend={tr('Assigned across proxy groups')} />
    </section>

    <section class="course-card surface" aria-labelledby="proxies-heading">
      <div class="card-title-row">
        <h2 id="proxies-heading">{tr('Proxies')}</h2>
        <Button class="mini-add" type="button" onclick={() => void store.load()} disabled={store.loading}>
          <svg class="icon"><use href="#i-refresh" /></svg>
          {tr('Refresh current page')}
        </Button>
      </div>
      <p class="card-subtitle">{tr('{proxies} proxies · {endpoints} endpoints · {providers} providers', { proxies: store.proxies.length, endpoints: store.endpointCount, providers: store.providerCount })}</p>
      <div class="page-toolbar mt-3 items-center">
        <Input class="min-w-0 flex-1" type="search" bind:value={store.query} placeholder={tr('Search proxies…')} aria-label={tr('Search proxies')} />
        <SelectOptions
         
          bind:value={store.statusFilter}
          items={[{ label: tr('All statuses'), value: 'all' }, { label: tr('Enabled'), value: 'enabled' }, { label: tr('Disabled'), value: 'disabled' }]}
        display={{ ariaLabel: tr('Filter by status') }} />
      </div>
      <div class="mt-3 grid content-start gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,360px),1fr))]">
    {#each store.filtered as proxy (proxy.id)}
      <article class="grid content-start gap-3 rounded-xl border border-line bg-surface p-3.5 shadow-sm">
        <div class="flex min-w-0 items-center gap-2.5">
          <span class="grid h-10 w-10 flex-none place-items-center rounded-xl border border-db-accent-line bg-db-accent-tint text-accent"><GitBranch size={18} /></span>
          <div class="grid min-w-0 flex-1 gap-[3px]"><strong class="truncate text-label text-ink">{proxy.name}</strong><code class="truncate text-caption text-muted">{proxy.id}</code></div>
          <span class="status" class:complete={proxy.enabled} class:pending={!proxy.enabled}>{tr(proxy.enabled ? 'Enabled' : 'Disabled')}</span>
        </div>
        <div class="flex flex-wrap gap-[7px] text-caption text-muted">
          <span class="rounded-full bg-surface-sunken px-2 py-1">{tr('{count} endpoints', { count: proxy.endpoints.length })}</span>
          <span class="rounded-full bg-surface-sunken px-2 py-1">{tr('{count} providers', { count: proxy.provider_count })}</span>
          <span class="rounded-full bg-surface-sunken px-2 py-1">{tr(proxy.strategy === 'round_robin' ? 'Round robin' : 'Priority')}</span>
          {#if proxy.last_check}<span class="status complete">{tr('Proxy live')}: {proxy.last_check.live_count}</span><span class="status error">{tr('Proxy unavailable')}: {proxy.last_check.die_count}</span>{/if}
        </div>
        <div class="grid content-start gap-1.5">
          {#each proxy.endpoints.slice(0, 4) as endpoint (endpoint.priority)}
            <div class="flex items-center justify-between gap-2 rounded-[9px] border border-line bg-surface px-2 py-[7px] text-caption text-muted">
              <code class="min-w-0 truncate text-ink">{endpoint.ref_proxy_id ? `↳ ${store.options.find((option) => option.id === endpoint.ref_proxy_id)?.name ?? endpoint.ref_proxy_id}` : endpoint.url}</code>
              <span class="flex-none">{tr(endpoint.has_secret ? 'Auth' : 'No auth')}</span>
            </div>
          {/each}
          {#if proxy.endpoints.length > 4}<small class="text-caption text-muted">{tr('+{count} more', { count: proxy.endpoints.length - 4 })}</small>{/if}
        </div>
        <div class="flex justify-end gap-2 border-t border-line pt-2.5"><Button class="page-action" type="button" disabled={store.checkingId !== null} onclick={() => void store.runCheck(proxy)}>{#if store.checkingId === proxy.id}<span class="spin">◌</span>{/if}{tr(store.checkingId === proxy.id ? 'Checking…' : 'Check live')}</Button><Button class="page-action" type="button" onclick={() => store.openEdit(proxy)}><svg class="icon"><use href="#i-edit" /></svg>{tr('Edit')}</Button><Button class="page-action danger" type="button" onclick={() => store.askDelete(proxy)}><Trash2 size={14} />{tr('Delete')}</Button></div>
      </article>
    {:else}
      <div class="col-span-full"><EmptyState icon="providers" title={store.query ? tr('No proxies match your search.') : tr('No proxies configured yet.')} description="" /></div>
    {/each}
      </div>
    </section>
  </div>
{/if}

<Dialog copy={{ title: tr(store.editingId ? 'Edit proxy' : 'Add proxy'), kicker: tr('Egress proxy'), closeLabel: tr('Close dialog') }}  bind:open={store.editDialog} variant='wide' class="proxy-edit-dialog" preventClose={store.saving} actions={{ onClose: () => { store.editDialog = false; } }}>
  <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void store.save(); }}>
    <div class="grid items-start gap-4 min-[760px]:grid-cols-[minmax(0,290px)_minmax(0,1fr)]">
      <section class="grid content-start gap-3.5">
        <label class="field">{tr('Proxy name')}<Input maxlength={256} bind:value={store.draft.name} placeholder={tr('e.g. Residential pool')} required /></label>
        <label class="field">{tr('Endpoint selection')}<SelectOptions bind:value={store.draft.strategy} items={[{ label: tr('Priority order'), value: 'priority' }, { label: tr('Round robin'), value: 'round_robin' }]} display={{ ariaLabel: tr('Endpoint selection') }} /></label>
        <Checkbox checked={store.draft.enabled} label={tr('Enable this proxy')} onCheckedChange={(checked) => store.draft.enabled = checked === true} />
        <p class="mb-0 text-caption leading-relaxed text-muted">{tr('A group expands in place. Fallback happens only when connecting to an endpoint fails.')}</p>
      </section>
      <section class="grid min-w-0 content-start gap-3">
        <div class="flex items-center justify-between gap-3">
          <h3 class="m-0 text-label text-ink">{tr('Endpoints and groups')}</h3>
          <Button class="secondary-button compact" type="button" onclick={store.addEndpoint} disabled={store.draft.endpoints.length >= 64}><Plus size={14}/>{tr('Add endpoint')}</Button>
        </div>
        <div class="grid max-h-[min(56vh,620px)] content-start gap-2.5 overflow-y-auto pe-1">
          {#each store.draft.endpoints as endpoint, index (index)}
            <ProxyEndpointEditor
              {endpoint}
              {index}
              {tr}
              optionsState={{ options: store.options, loading: store.optionsLoading, query: store.optionsQuery, hasMore: store.optionCursor !== null, onSearch: (search) => { void store.loadMoreProxyOptions(search); }, onMore: () => { void store.loadMoreProxyOptions(store.optionsQuery); } }}
              onChange={(next) => (store.draft.endpoints[index] = next)}
              onMove={(direction) => store.moveEndpoint(index, direction)}
              onRemove={() => store.removeEndpoint(index)}
            />
          {/each}
        </div>
      </section>
    </div>
    <div class="modal-actions"><Button class="secondary-button" type="button" onclick={() => (store.editDialog = false)}>{tr('Cancel')}</Button><Button class="primary-button" type="submit" disabled={store.saving}>{#if store.saving}<span class="spin">◌</span>{tr('Saving…')}{:else}<Save size={14}/>{tr('Save proxy')}{/if}</Button></div>
  </form>
</Dialog>

<Dialog copy={{ title: tr('Delete proxy?'), kicker: tr('Egress proxy'), closeLabel: tr('Close dialog') }}  bind:open={store.deleteDialog} actions={{ onClose: () => { store.deleteDialog = false; } }}>
  <div class="modal-form"><p>{tr('Delete {name}? Providers or proxy groups still using it will block deletion.', { name: store.deleting?.name ?? '' })}</p><div class="modal-actions"><Button class="secondary-button" type="button" onclick={() => store.deleteDialog = false}>{tr('Cancel')}</Button><Button class="danger-button" type="button" disabled={store.deleteBusy} onclick={() => void store.confirmDelete()}>{tr(store.deleteBusy ? 'Deleting…' : 'Delete proxy')}</Button></div></div>
</Dialog>

