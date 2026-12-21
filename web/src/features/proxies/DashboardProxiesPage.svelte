<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { GitBranch, Trash2 } from '@lucide/svelte';
  import type { Translate } from '../../lib/format';
  import { modalLayer } from '../../lib/modal-layer';
  import ProxyEndpointEditor from './ProxyEndpointEditor.svelte';
  import BulkProxyImportDialog from './BulkProxyImportDialog.svelte';
  import { createProxiesStore } from './proxies.store.svelte';
  import './proxies-v2.css';

  let { tr }: { tr: Translate } = $props();
  const store = createProxiesStore(() => tr);
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

<div class="page-head"><div><h1>{tr('Proxies')}</h1><p class="lede">{tr('Configure egress proxy groups and ordered connect fallbacks.')}</p></div><div class="actions"><BulkProxyImportDialog buttonClass="btn" {tr} onImported={store.onBulkImported} /><button class="btn btn--solid" type="button" onclick={store.openCreate}>{tr('Add proxy')}</button></div></div>

{#if store.error}<div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{tr('Could not load proxies')}</strong><p>{store.error}</p></div><button class="btn btn--sm" type="button" onclick={() => void store.load()}>{tr('Retry')}</button></div>
{:else if store.loading}<div class="metrics" aria-label={tr('Loading proxies')}>{#each Array(4) as _, i (i)}<div class="metric"><dt>{tr('Loading')}</dt><dd>—</dd></div>{/each}</div>
{:else}
  <dl class="metrics"><div class="metric"><dt>{tr('Total proxies')}</dt><dd>{store.proxies.length}</dd></div><div class="metric"><dt>{tr('Enabled')}</dt><dd>{store.enabledCount}</dd></div><div class="metric"><dt>{tr('Endpoints')}</dt><dd>{store.endpointCount}</dd></div><div class="metric"><dt>{tr('Providers')}</dt><dd>{store.providerCount}</dd></div></dl>
  <section class="panel">
    <div class="sec-head"><div><h2>{tr('Proxies')}</h2><p>{tr('{proxies} proxies · {endpoints} endpoints · {providers} providers', { proxies: store.proxies.length, endpoints: store.endpointCount, providers: store.providerCount })}</p></div><button class="btn btn--sm" type="button" onclick={() => void store.load()}>{tr('Refresh current page')}</button></div>
    <div class="filters">
      <label class="field field--inline" style="flex:1 1 240px"><span class="sr-only">{tr('Search proxies')}</span><input class="input" type="search" bind:value={store.query} placeholder={tr('Search proxies…')} /></label>
      <label class="field field--inline" style="flex:0 1 180px"><span class="sr-only">{tr('Filter by status')}</span><select class="select" bind:value={store.statusFilter} aria-label={tr('Filter by status')}><option value="all">{tr('All statuses')}</option><option value="enabled">{tr('Enabled')}</option><option value="disabled">{tr('Disabled')}</option></select></label>
    </div>
    <div class="proxy-grid">
      {#each store.filtered as proxy (proxy.id)}
        <article class="card">
          <div class="card-head"><div class="card-title"><GitBranch size={15} /> {proxy.name}</div><span class="badge {proxy.enabled ? 'badge--ok' : 'badge--off'}">{tr(proxy.enabled ? 'Enabled' : 'Disabled')}</span></div>
          <p class="card-sub mono-chip">{proxy.id}</p>
          <p class="card-meta"><span class="chip">{tr('{count} endpoints', { count: proxy.endpoints.length })}</span><span class="chip">{tr('{count} providers', { count: proxy.provider_count })}</span><span class="chip">{tr(proxy.strategy === 'round_robin' ? 'Round robin' : 'Priority')}</span>{#if proxy.last_check}<span class="chip">{tr('Live · {count}', { count: proxy.last_check.live_count })}</span><span class="chip">{tr('Proxy unavailable: {count}', { count: proxy.last_check.die_count })}</span>{/if}</p>
          <div class="endpoint-list">{#each proxy.endpoints.slice(0, 4) as endpoint, index (endpoint.priority)}<div class="endpoint-item"><span class="endpoint-index">{index + 1}</span><span class="endpoint-main"><span class="endpoint-url">{endpoint.ref_proxy_id ?? endpoint.url}</span><span class="endpoint-meta">{tr(endpoint.has_secret ? 'Auth' : 'No auth')} · {tr('Priority')} {endpoint.priority}</span></span></div>{/each}</div>
          <div class="proxy-foot"><span class="proxy-check">{proxy.endpoints.length} {tr('Endpoints')}</span><div class="card-actions"><button class="btn btn--sm" type="button" onclick={() => void store.runCheck(proxy)} disabled={store.checkingId !== null}>{tr(store.checkingId === proxy.id ? 'Checking…' : 'Check live')}</button><button class="btn btn--sm" type="button" onclick={() => store.openEdit(proxy)}>{tr('Edit')}</button><button class="btn btn--sm btn--danger" type="button" onclick={() => store.askDelete(proxy)}><Trash2 size={14} />{tr('Delete')}</button></div></div>
        </article>
      {:else}<p class="empty">{store.query ? tr('No proxies match your search.') : tr('No proxies configured yet.')}</p>{/each}
    </div>
  </section>
{/if}

<dialog class="modal modal--drawer" use:modalLayer={{ open: store.editDialog, handleDismiss: true }} onclose={() => (store.editDialog = false)}>
  <form onsubmit={(event) => { event.preventDefault(); void store.save(); }}>
    <div class="modal-head"><div><h2>{tr(store.editingId ? 'Edit proxy' : 'Add proxy')}</h2><p>{tr('Egress proxy')}</p></div></div>
    <div class="modal-body"><label class="field"><span>{tr('Proxy name')}</span><input class="input" maxlength={256} bind:value={store.draft.name} placeholder={tr('e.g. Residential pool')} required /></label><label class="field"><span>{tr('Endpoint selection')}</span><select class="select" bind:value={store.draft.strategy}><option value="priority">{tr('Priority order')}</option><option value="round_robin">{tr('Round robin')}</option></select></label><label class="check"><input type="checkbox" bind:checked={store.draft.enabled} /><span>{tr('Enable this proxy')}</span></label><p class="form-note">{tr('A group expands in place. Fallback happens only when connecting to an endpoint fails.')}</p><h3>{tr('Endpoints and groups')}</h3><button class="btn btn--sm" type="button" onclick={store.addEndpoint} disabled={store.draft.endpoints.length >= 64}>+ {tr('Add endpoint')}</button>{#each store.draft.endpoints as endpoint, index (index)}<ProxyEndpointEditor {endpoint} {index} {tr} optionsState={{ options: store.options, loading: store.optionsLoading, query: store.optionsQuery, hasMore: store.optionCursor !== null, onSearch: (search) => { void store.loadMoreProxyOptions(search); }, onMore: () => { void store.loadMoreProxyOptions(store.optionsQuery); } }} onChange={(next) => (store.draft.endpoints[index] = next)} onMove={(direction) => store.moveEndpoint(index, direction)} onRemove={() => store.removeEndpoint(index)} />{/each}</div>
    <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.editDialog = false)}>{tr('Cancel')}</button><button class="btn btn--solid" type="submit" disabled={store.saving}>{tr('Save')}</button></div>
  </form>
</dialog>
