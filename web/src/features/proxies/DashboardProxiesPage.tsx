import SelectOptions from '../../components/ui/SelectOptions';
import { createEffect, For, onCleanup, onMount, Show, createSignal } from 'solid-js';
import { GitBranch, Trash2 } from 'lucide-solid';
import BulkProxyImportDialogSolid from './BulkProxyImportDialog';
import ProxyEndpointEditorSolid from './ProxyEndpointEditor';
import { createProxiesStore } from './proxies.store';
import { modalLayer } from '../../lib/ui/modal-layer';
import type { Translate } from '../../lib/format';
import type { GatewayProxy } from '../../lib/types/proxies';
import '../../styles/dialog.css';
import { buttonClass } from '../../components/ui/button-classes';

const smButton = buttonClass('default', 'sm');
const solidButton = buttonClass('solid');
const defaultButton = buttonClass('default');
const dangerButton = buttonClass('danger');
const deleteButton = 'inline-flex h-7 items-center justify-center gap-1 rounded-[8px] border border-[color-mix(in_srgb,var(--fail)_34%,var(--rule))] bg-fail-bg px-2.5 py-0 text-[12px] font-medium text-fail no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] hover:bg-[color-mix(in_srgb,var(--fail)_14%,var(--surface))] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-[15px] [&_svg]:w-[15px]';
const pageHead = 'flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-6 gap-y-4';
const pageTitle = 'text-[26px] font-semibold leading-[1.2] tracking-[-0.02em]';
const lede = 'mt-1.5 max-w-[72ch] text-[15px] text-ink-2';
const actions = 'flex min-w-0 max-w-full flex-wrap gap-2';
const banner = 'flex items-start gap-2.5 rounded-[9px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg px-[13px] py-[11px] text-[12.5px] leading-[1.5] text-fail';
const panel = 'min-w-0 max-w-full';
const secHead = 'mb-4 flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-4 gap-y-2';
const secTitle = 'text-[16px] font-semibold';
const secSub = 'mt-0.5 text-[13px] text-ink-2';
const searchField = 'grid min-w-60 flex-[1_1_240px] gap-1.5 [&>span]:text-[12px] [&>span]:text-ink-2';
const statusField = 'grid min-w-37.5 flex-[0_1_180px] gap-1.5 [&>span]:text-[12px] [&>span]:text-ink-2';
const textInput = 'w-full min-w-0 h-[34px] rounded-[8px] border border-rule bg-surface px-2.5 text-ink outline-none [transition:border-color_120ms_ease] placeholder:text-ink-3 focus:border-ink';
const chip = 'inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border border-rule bg-surface-2 px-[7px] py-0.5 text-[11px] text-ink-2';
const statusBase = "inline-flex items-center gap-[5px] whitespace-nowrap text-[12px] before:content-[''] before:size-[7px] before:shrink-0 before:rounded-full before:bg-[var(--off)]";
const emptyText = 'py-5 text-center text-ink-2';
const fieldBlock = 'block min-w-0 [&>span]:text-[12px] [&>span]:text-ink-2';
const checkRow = 'flex cursor-pointer items-start gap-[9px] text-[13px] text-ink [&>input]:m-0 [&>input]:mt-0.5 [&>input]:h-[15px] [&>input]:w-[15px] [&>input]:shrink-0 [&>input]:[accent-color:var(--accent)]';
const formNote = 'm-0 text-[12px] leading-[1.5] text-ink-2';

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
      <article class="grid min-w-0 gap-2 rounded-(--radius) border border-rule bg-surface p-3 transition-[border-color,box-shadow,background-color] duration-200 hover:border-accent/50 hover:shadow-[0_0_18px_color-mix(in_srgb,var(--accent)_12%,transparent)]">
        <div class="flex min-w-0 items-center gap-2">
          <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-hover text-ink"><GitBranch size={16} /></span>
          <strong class="min-w-0 flex-1 truncate text-sm font-medium">{proxy.name}</strong>
          <span class={`${statusBase} ${proxy.enabled ? 'text-ok' : 'text-muted'}`}>{props.tr(proxy.enabled ? 'Enabled' : 'Disabled')}</span>
        </div>
        <p class="truncate font-mono text-xs text-muted">{proxy.id}</p>
        <div class="flex flex-wrap gap-1.5">
          <span class={chip}>{props.tr('{count} endpoints', { count: proxy.endpoints.length })}</span>
          <span class={chip}>{props.tr('{count} providers', { count: proxy.provider_count })}</span>
          <span class={chip}>{props.tr(proxy.strategy === 'round_robin' ? 'Round robin' : 'Priority')}</span>
          <Show when={proxy.last_check}>
            {(check) => <><span class={chip}>{props.tr('Live · {count}', { count: check().live_count })}</span><span class={chip}>{props.tr('Proxy unavailable: {count}', { count: check().die_count })}</span></>}
          </Show>
        </div>
        <div class="grid gap-1.5">
          <For each={proxy.endpoints.slice(0, 4)}>{(endpoint, index) =>
            <div class={`flex min-w-0 items-center gap-2 rounded-lg border border-rule bg-surface-sunken px-2 py-2 ${endpoint.enabled ? '' : 'opacity-55'}`}>
              <span class="grid size-5.5 shrink-0 place-items-center rounded-md border border-rule bg-surface font-mono text-[10px] font-semibold text-muted">{index() + 1}</span>
              <span class="grid min-w-0 flex-1 gap-0.5"><span class="truncate font-mono text-xs">{endpoint.ref_proxy_id ?? endpoint.url}</span><span class="flex flex-wrap gap-x-2 text-micro text-muted">{props.tr(endpoint.has_secret ? 'Auth' : 'No auth')} · {props.tr('Priority')} {endpoint.priority}</span></span>
            </div>
          }</For>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-2.5">
          <span class="text-micro text-muted">{proxy.endpoints.length} {props.tr('Endpoints')}</span>
          <div class="flex flex-wrap gap-1.5">
            <button class={smButton} type="button" onClick={() => void store.runCheck(proxy)} disabled={store.checkingId !== null}>{props.tr(store.checkingId === proxy.id ? 'Checking…' : 'Check live')}</button>
            <button class={smButton} type="button" onClick={() => store.openEdit(proxy)}>{props.tr('Edit')}</button>
            <button class={deleteButton} type="button" onClick={() => store.askDelete(proxy)}><Trash2 size={14} />{props.tr('Delete')}</button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <>
      <div class={pageHead}>
        <div><h1 class={pageTitle}>{props.tr('Proxies')}</h1><p class={lede}>{props.tr('Configure egress proxy groups and ordered connect fallbacks.')}</p></div>
        <Show when={store.loading || store.proxies.length > 0}><div class={actions}><BulkProxyImportDialogSolid tr={props.tr} onImported={store.onBulkImported} /><button class={solidButton} type="button" onClick={store.openCreate}>{props.tr('Add proxy')}</button></div></Show>
      </div>

      <Show when={store.error}><div class={banner} role="alert"><div class="min-w-0"><strong class="font-semibold">{props.tr('Could not load proxies')}</strong><p class="opacity-90">{store.error}</p></div><button class={smButton} type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button></div></Show>
      <Show when={!store.error}>
        <Show when={store.loading || store.proxies.length > 0}><Show when={store.loading} fallback={<dl class="metrics">
          <div class="metric"><dt>{props.tr('Total proxies')}</dt><dd>{store.proxies.length}</dd></div>
          <div class="metric"><dt>{props.tr('Enabled')}</dt><dd>{store.enabledCount}</dd></div>
          <div class="metric"><dt>{props.tr('Endpoints')}</dt><dd>{store.endpointCount}</dd></div>
          <div class="metric"><dt>{props.tr('Providers')}</dt><dd>{store.providerCount}</dd></div>
        </dl>}>
          <dl class="metrics" aria-label={props.tr('Loading proxies')}>{[0, 1, 2, 3].map((item) => <div class="metric" data-skeleton={item}><dt>{props.tr('Loading')}</dt><dd>—</dd></div>)}</dl>
        </Show></Show>
        <section class={panel}>
          <Show when={store.loading || store.proxies.length > 0}>
          <div class={secHead}><div><h2 class={secTitle}>{props.tr('Proxies')}</h2><p class={secSub}>{props.tr('{proxies} proxies · {endpoints} endpoints · {providers} providers', { proxies: store.proxies.length, endpoints: store.endpointCount, providers: store.providerCount })}</p></div><button class={smButton} type="button" onClick={() => void store.load()}>{props.tr('Refresh current page')}</button></div>
          <div class="flex flex-wrap items-center gap-2.5">
            <label class={searchField}><span class="sr-only">{props.tr('Search proxies')}</span><input class={textInput} type="search" value={store.query} placeholder={props.tr('Search proxies…')} onInput={(event) => { store.query = event.currentTarget.value; }} /></label>
            <label class={statusField}><span class="sr-only">{props.tr('Filter by status')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Filter by status') }} value={store.statusFilter} items={[{ value: 'all', label: props.tr('All statuses') }, { value: 'enabled', label: props.tr('Enabled') }, { value: 'disabled', label: props.tr('Disabled') }]} onValueChange={(next) => { store.statusFilter = next; }} /></label>
          </div>
          </Show>
          <div class="mt-4 grid grid-cols-1 gap-4 min-[760px]:grid-cols-2">
            <For each={store.filtered}>{proxyCard}</For>
            <Show when={!store.filtered.length}><div class="col-span-full grid justify-items-center gap-2.5 rounded-xl border border-rule bg-surface p-8"><p class={emptyText}>{store.query ? props.tr('No proxies match your search.') : props.tr('No proxies configured yet.')}</p><Show when={!store.query && store.proxies.length === 0}><button class={solidButton} type="button" onClick={store.openCreate}>{props.tr('Add proxy')}</button></Show></div></Show>
          </div>
        </section>
      </Show>

      <dialog ref={setEditDialog} class="modal modal--drawer" aria-labelledby="proxy-edit-title" onClose={() => { store.editDialog = false; }}>
        <form onSubmit={(event) => { event.preventDefault(); void store.save(); }}>
          <div class="modal-heading drawer-header flex items-start justify-between gap-4 sticky top-0 z-2 m-0 flex-none border-b border-rule bg-surface px-5 py-4"><div><h2 id="proxy-edit-title">{props.tr(store.editingId ? 'Edit proxy' : 'Add proxy')}</h2><p>{props.tr('Egress proxy')}</p></div></div>
          <div class="modal-body grid gap-3.5">
            <label class={fieldBlock}><span>{props.tr('Proxy name')}</span><input class={textInput} maxLength={256} value={store.draft.name} placeholder={props.tr('e.g. Residential pool')} required onInput={(event) => { store.draft.name = event.currentTarget.value; }} /></label>
            <label class={fieldBlock}><span>{props.tr('Endpoint selection')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Endpoint selection') }} value={store.draft.strategy} items={[{ value: 'priority', label: props.tr('Priority order') }, { value: 'round_robin', label: props.tr('Round robin') }]} onValueChange={(next) => { store.draft.strategy = next as 'priority' | 'round_robin'; }} /></label>
            <label class={checkRow}><input type="checkbox" checked={store.draft.enabled} onChange={(event) => { store.draft.enabled = event.currentTarget.checked; }} /><span>{props.tr('Enable this proxy')}</span></label>
            <p class={formNote}>{props.tr('A group expands in place. Fallback happens only when connecting to an endpoint fails.')}</p>
            <h3>{props.tr('Endpoints and groups')}</h3>
            <button class={`${smButton} self-start`} type="button" onClick={store.addEndpoint} disabled={store.draft.endpoints.length >= 64}>+ {props.tr('Add endpoint')}</button>
            <For each={store.draft.endpoints}>{(endpoint, index) => <ProxyEndpointEditorSolid endpoint={endpoint} index={index()} tr={props.tr} optionsState={endpointOptions(store)} onChange={(next) => updateEndpoint(index(), next)} onMove={(direction) => store.moveEndpoint(index(), direction)} onRemove={() => store.removeEndpoint(index())} />}</For>
          </div>
          <div class="modal-actions"><button class={defaultButton} type="button" onClick={() => { store.editDialog = false; }}>{props.tr('Cancel')}</button><button class={solidButton} type="submit" disabled={store.saving}>{props.tr('Save')}</button></div>
        </form>
      </dialog>

      <dialog ref={setDeleteDialog} class="modal" aria-labelledby="proxy-delete-title" onClose={store.cancelDelete}>
        <div class="modal-heading"><div><h2 id="proxy-delete-title">{props.tr('Delete proxy')}</h2></div></div>
        <div class="modal-body"><p>{props.tr('Delete {name}? This cannot be undone.', { name: store.deleting?.name ?? '' })}</p></div>
        <div class="modal-actions"><button class={defaultButton} type="button" onClick={store.cancelDelete}>{props.tr('Cancel')}</button><button class={dangerButton} type="button" disabled={store.deleteBusy} onClick={() => void store.confirmDelete()}>{props.tr('Delete')}</button></div>
      </dialog>
    </>
  );
}
