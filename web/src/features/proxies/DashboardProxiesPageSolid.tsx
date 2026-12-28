import { createEffect, For, onCleanup, onMount, Show, createSignal } from 'solid-js';
import { GitBranch, Trash2 } from 'lucide-solid';
import BulkProxyImportDialogSolid from './BulkProxyImportDialogSolid';
import ProxyEndpointEditorSolid from './ProxyEndpointEditorSolid';
import { createProxiesStore } from './proxies.store';
import { modalLayer } from '../../lib/modal-layer';
import type { Translate } from '../../lib/format';
import type { GatewayProxy } from '../../lib/types/proxies';
import '../../styles/dialog.css';

export interface DashboardProxiesPageSolidProps {
  tr: Translate;
}

const endpointOptions = (store: ReturnType<typeof createProxiesStore>) => ({
  get options() { return store.options; },
  get loading() { return store.optionsLoading; },
  get query() { return store.optionsQuery; },
  get hasMore() { return store.optionCursor !== null; },
  onSearch: (query: string) => { void store.loadMoreProxyOptions(query); },
  onMore: () => { void store.loadMoreProxyOptions(store.optionsQuery); },
});

export default function DashboardProxiesPageSolid(props: DashboardProxiesPageSolidProps) {
  const store = createProxiesStore(() => props.tr);
  const [editDialog, setEditDialog] = createSignal<HTMLDialogElement>();
  const [deleteDialog, setDeleteDialog] = createSignal<HTMLDialogElement>();
  let editLayer: ReturnType<typeof modalLayer> | undefined;
  let deleteLayer: ReturnType<typeof modalLayer> | undefined;

  onMount(() => {
    const unmount = store.mount();
    onCleanup(() => { unmount(); store.dispose(); });
  });

  createEffect(() => {
    const element = editDialog();
    if (!element) return;
    if (!editLayer) editLayer = modalLayer(element, { open: store.editDialog, handleDismiss: true });
    else editLayer.update({ open: store.editDialog, handleDismiss: true });
  });
  createEffect(() => {
    const element = deleteDialog();
    if (!element) return;
    if (!deleteLayer) deleteLayer = modalLayer(element, { open: store.deleteDialog, handleDismiss: true });
    else deleteLayer.update({ open: store.deleteDialog, handleDismiss: true });
  });
  onCleanup(() => { editLayer?.destroy(); deleteLayer?.destroy(); });

  function updateEndpoint(index: number, endpoint: GatewayProxy['endpoints'][number]): void {
    store.draft.endpoints[index] = endpoint;
  }

  function proxyCard(proxy: GatewayProxy) {
    return (
      <article class="grid min-w-0 gap-2 rounded-[10px] border border-[var(--rule)] bg-surface p-3 shadow-none transition-[border-color,box-shadow,background-color] duration-200 hover:border-accent/50 hover:bg-surface-hover hover:shadow-[0_0_18px_color-mix(in_srgb,var(--accent)_12%,transparent)]">
        <div class="flex min-w-0 items-center gap-2">
          <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-hover text-ink"><GitBranch size={16} /></span>
          <strong class="min-w-0 flex-1 truncate text-sm font-medium">{proxy.name}</strong>
          <span class={`status inline-flex items-center gap-1.5 ${proxy.enabled ? 'text-[var(--ok)]' : 'text-muted'}`}>{props.tr(proxy.enabled ? 'Enabled' : 'Disabled')}</span>
        </div>
        <p class="m-0 truncate font-mono text-xs text-muted">{proxy.id}</p>
        <div class="flex flex-wrap gap-1.5">
          <span class="rounded border border-[var(--rule)] px-1.5 py-px text-[11px]">{props.tr('{count} endpoints', { count: proxy.endpoints.length })}</span>
          <span class="rounded border border-[var(--rule)] px-1.5 py-px text-[11px]">{props.tr('{count} providers', { count: proxy.provider_count })}</span>
          <span class="rounded border border-[var(--rule)] px-1.5 py-px text-[11px]">{props.tr(proxy.strategy === 'round_robin' ? 'Round robin' : 'Priority')}</span>
          <Show when={proxy.last_check}>
            {(check) => <><span class="rounded border border-[var(--rule)] px-1.5 py-px text-[11px]">{props.tr('Live · {count}', { count: check().live_count })}</span><span class="rounded border border-[var(--rule)] px-1.5 py-px text-[11px]">{props.tr('Proxy unavailable: {count}', { count: check().die_count })}</span></>}
          </Show>
        </div>
        <div class="grid gap-1.5">
          <For each={proxy.endpoints.slice(0, 4)}>{(endpoint, index) =>
            <div class={`flex min-w-0 items-center gap-2 rounded-lg border border-[var(--rule)] bg-surface-2 px-2 py-2 ${endpoint.enabled ? '' : 'opacity-55'}`}>
              <span class="grid size-[22px] shrink-0 place-items-center rounded-md border border-[var(--rule)] bg-surface font-mono text-[10px] font-semibold text-ink-2">{index() + 1}</span>
              <span class="grid min-w-0 flex-1 gap-0.5"><span class="truncate font-mono text-xs">{endpoint.ref_proxy_id ?? endpoint.url}</span><span class="flex flex-wrap gap-x-2 text-[11px] text-ink-2">{props.tr(endpoint.has_secret ? 'Auth' : 'No auth')} · {props.tr('Priority')} {endpoint.priority}</span></span>
            </div>
          }</For>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--rule)] pt-2.5">
          <span class="text-[11px] text-ink-2">{proxy.endpoints.length} {props.tr('Endpoints')}</span>
          <div class="flex flex-wrap gap-1.5">
            <button class="btn btn--sm" type="button" onClick={() => void store.runCheck(proxy)} disabled={store.checkingId !== null}>{props.tr(store.checkingId === proxy.id ? 'Checking…' : 'Check live')}</button>
            <button class="btn btn--sm" type="button" onClick={() => store.openEdit(proxy)}>{props.tr('Edit')}</button>
            <button class="btn btn--sm btn--danger inline-flex items-center gap-1" type="button" onClick={() => store.askDelete(proxy)}><Trash2 size={14} />{props.tr('Delete')}</button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <>
      <div class="page-head">
        <div><h1>{props.tr('Proxies')}</h1><p class="lede">{props.tr('Configure egress proxy groups and ordered connect fallbacks.')}</p></div>
        <div class="actions"><BulkProxyImportDialogSolid tr={props.tr} onImported={store.onBulkImported} /><button class="btn btn--solid" type="button" onClick={store.openCreate}>{props.tr('Add proxy')}</button></div>
      </div>

      <Show when={store.error}><div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{props.tr('Could not load proxies')}</strong><p>{store.error}</p></div><button class="btn btn--sm" type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button></div></Show>
      <Show when={!store.error}>
        <Show when={store.loading} fallback={<dl class="metrics">
          <div class="metric"><dt>{props.tr('Total proxies')}</dt><dd>{store.proxies.length}</dd></div>
          <div class="metric"><dt>{props.tr('Enabled')}</dt><dd>{store.enabledCount}</dd></div>
          <div class="metric"><dt>{props.tr('Endpoints')}</dt><dd>{store.endpointCount}</dd></div>
          <div class="metric"><dt>{props.tr('Providers')}</dt><dd>{store.providerCount}</dd></div>
        </dl>}>
          <dl class="metrics" aria-label={props.tr('Loading proxies')}>{[0, 1, 2, 3].map((item) => <div class="metric" data-skeleton={item}><dt>{props.tr('Loading')}</dt><dd>—</dd></div>)}</dl>
        </Show>
        <section class="panel">
          <div class="sec-head"><div><h2>{props.tr('Proxies')}</h2><p>{props.tr('{proxies} proxies · {endpoints} endpoints · {providers} providers', { proxies: store.proxies.length, endpoints: store.endpointCount, providers: store.providerCount })}</p></div><button class="btn btn--sm" type="button" onClick={() => void store.load()}>{props.tr('Refresh current page')}</button></div>
          <div class="flex flex-wrap items-center gap-2.5">
            <label class="field min-w-[240px] flex-[1_1_240px]"><span class="sr-only">{props.tr('Search proxies')}</span><input class="input" type="search" value={store.query} placeholder={props.tr('Search proxies…')} onInput={(event) => { store.query = event.currentTarget.value; }} /></label>
            <label class="field min-w-[150px] flex-[0_1_180px]"><span class="sr-only">{props.tr('Filter by status')}</span><select class="select" value={store.statusFilter} aria-label={props.tr('Filter by status')} onChange={(event) => { store.statusFilter = event.currentTarget.value; }}><option value="all">{props.tr('All statuses')}</option><option value="enabled">{props.tr('Enabled')}</option><option value="disabled">{props.tr('Disabled')}</option></select></label>
          </div>
          <div class="mt-4 grid grid-cols-1 gap-4 min-[760px]:grid-cols-2">
            <For each={store.filtered}>{proxyCard}</For>
            <Show when={!store.filtered.length}><p class="empty">{store.query ? props.tr('No proxies match your search.') : props.tr('No proxies configured yet.')}</p></Show>
          </div>
        </section>
      </Show>

      <dialog ref={setEditDialog} class="modal modal--drawer" aria-labelledby="proxy-edit-title" onClose={() => { store.editDialog = false; }}>
        <form onSubmit={(event) => { event.preventDefault(); void store.save(); }}>
          <div class="modal-head"><div><h2 id="proxy-edit-title">{props.tr(store.editingId ? 'Edit proxy' : 'Add proxy')}</h2><p>{props.tr('Egress proxy')}</p></div></div>
          <div class="modal-body grid gap-3.5">
            <label class="field block"><span>{props.tr('Proxy name')}</span><input class="input" maxLength={256} value={store.draft.name} placeholder={props.tr('e.g. Residential pool')} required onInput={(event) => { store.draft.name = event.currentTarget.value; }} /></label>
            <label class="field block"><span>{props.tr('Endpoint selection')}</span><select class="select" value={store.draft.strategy} onChange={(event) => { store.draft.strategy = event.currentTarget.value as 'priority' | 'round_robin'; }}><option value="priority">{props.tr('Priority order')}</option><option value="round_robin">{props.tr('Round robin')}</option></select></label>
            <label class="check"><input type="checkbox" checked={store.draft.enabled} onChange={(event) => { store.draft.enabled = event.currentTarget.checked; }} /><span>{props.tr('Enable this proxy')}</span></label>
            <p class="form-note">{props.tr('A group expands in place. Fallback happens only when connecting to an endpoint fails.')}</p>
            <h3>{props.tr('Endpoints and groups')}</h3>
            <button class="btn btn--sm self-start" type="button" onClick={store.addEndpoint} disabled={store.draft.endpoints.length >= 64}>+ {props.tr('Add endpoint')}</button>
            <For each={store.draft.endpoints}>{(endpoint, index) => <ProxyEndpointEditorSolid endpoint={endpoint} index={index()} tr={props.tr} optionsState={endpointOptions(store)} onChange={(next) => updateEndpoint(index(), next)} onMove={(direction) => store.moveEndpoint(index(), direction)} onRemove={() => store.removeEndpoint(index())} />}</For>
          </div>
          <div class="modal-actions"><button class="btn" type="button" onClick={() => { store.editDialog = false; }}>{props.tr('Cancel')}</button><button class="btn btn--solid" type="submit" disabled={store.saving}>{props.tr('Save')}</button></div>
        </form>
      </dialog>

      <dialog ref={setDeleteDialog} class="modal" aria-labelledby="proxy-delete-title" onClose={store.cancelDelete}>
        <div class="modal-head"><div><h2 id="proxy-delete-title">{props.tr('Delete proxy')}</h2></div></div>
        <div class="modal-body"><p>{props.tr('Delete {name}? This cannot be undone.', { name: store.deleting?.name ?? '' })}</p></div>
        <div class="modal-actions"><button class="btn" type="button" onClick={store.cancelDelete}>{props.tr('Cancel')}</button><button class="btn btn--danger" type="button" disabled={store.deleteBusy} onClick={() => void store.confirmDelete()}>{props.tr('Delete')}</button></div>
      </dialog>
    </>
  );
}
