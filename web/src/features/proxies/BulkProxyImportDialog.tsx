import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { AlertTriangle, Check, LoaderCircle, Save } from 'lucide-solid';
import { modalLayer } from '../../lib/ui/modal-layer';
import type { Translate } from '../../lib/format';
import { createBulkProxyImportStore } from './bulk-import.store';

const sharedButton = 'inline-flex items-center justify-center min-h-[var(--control-height)] px-2.5 border border-transparent rounded-control bg-transparent text-ink text-[12px] font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] hover:not-disabled:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus)] focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0';
const svgIcon = 'block size-3.5 flex-none fill-none stroke-current [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.8]';
const drawerOverlay = 'open:inset-0 open:w-[100vw] open:max-w-none open:h-dvh open:max-h-dvh open:border-0 open:rounded-none open:bg-transparent open:shadow-none open:flex open:items-stretch open:justify-end open:overflow-hidden';
const drawerHeading = 'sticky top-0 z-2 m-0 flex flex-none items-start justify-between gap-4 border-b border-rule bg-surface px-5 py-4';
const modalTitle = 'm-0 text-[17px] font-semibold';
const fieldLabel = 'grid min-w-0 gap-1.5 [&>span]:text-[12px] [&>span]:text-ink-2';
const textInput = 'w-full min-w-0 h-[34px] rounded-[8px] border border-rule bg-surface px-2.5 text-ink outline-none [transition:border-color_120ms_ease] placeholder:text-ink-3 focus:border-ink';
const formError = 'm-0 px-[11px] py-[9px] rounded-[8px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg text-[12px] leading-[1.45] text-fail';

interface BulkProxyImportDialogSolidProps {
  tr: Translate;
  onImported: (created: number) => void;
}

export default function BulkProxyImportDialogSolid(props: BulkProxyImportDialogSolidProps) {
  const store = createBulkProxyImportStore(() => props.tr, props.onImported);
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    if (!layer) layer = modalLayer(element, { open: store.open, handleDismiss: false });
    else layer.update({ open: store.open, handleDismiss: false });
    element.dataset.preventClose = store.busy ? 'true' : 'false';
  });
  onCleanup(() => layer?.destroy());

  function closeFromEvent(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (event.target === dialog() || target?.closest('[data-close-modal]')) {
      event.stopPropagation();
      store.close();
    }
  }

  return (
    <>
      <button class={`${sharedButton} gap-[7px]`} type="button" onClick={store.openDialog}><span class="inline-grid place-items-center"><svg class={svgIcon}><use href="#i-import" /></svg></span><span class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{props.tr('Bulk add')}</span></button>
      <dialog ref={setDialog} class={`modal modal--drawer ${drawerOverlay}`} aria-labelledby="bulk-proxy-title" onClick={closeFromEvent} onCancel={(event) => { event.preventDefault(); if (!store.busy) store.close(); }} onClose={store.close}>
        <div class="modal-card drawer-card">
          <div class={drawerHeading}>
            <div><h2 class={modalTitle} id="bulk-proxy-title">{props.tr('Bulk add proxies')}</h2></div>
            <button class={`modal-close ${sharedButton}`} type="button" data-close-modal aria-label={props.tr('Close dialog')}>×</button>
          </div>
          <div class="drawer-body">
            <form class="modal-form" onSubmit={(event) => { event.preventDefault(); void store.importAll(); }}>
              <p>{props.tr('Paste one proxy address per line. Bare host:port uses HTTP; http:// and https:// are also accepted. Lines beginning with # are ignored.')}</p>
              <label class={fieldLabel}><span>{props.tr('Proxy name prefix')}</span><input class={textInput} value={store.namePrefix} placeholder={props.tr('Proxy pool')} disabled={store.busy} maxLength={80} onInput={(event) => { store.namePrefix = event.currentTarget.value; }} /></label>
              <label class={fieldLabel}><span>{props.tr('Proxy list')}</span><textarea class="box-border min-h-42.5 w-full min-w-0 resize-y rounded-(--radius) border border-rule bg-surface p-3 font-mono text-xs leading-relaxed text-ink placeholder:text-muted focus:border-accent focus:outline-none [transition:border-color_120ms_ease]" value={store.text} rows={9} placeholder={'10.0.0.1:8080\nhttps://proxy.example:8443 # backup'} spellcheck={false} disabled={store.busy} onInput={(event) => { store.text = event.currentTarget.value; }} /></label>
              <Show when={store.parsed.errors.length} fallback={<p class="text-micro text-muted">{props.tr('{count} valid endpoints will create individual proxy groups.', { count: store.parsed.endpoints.length })}</p>}>
                <div class="flex gap-2 rounded-(--radius) border border-fail/40 bg-fail/10 p-2.5 text-xs text-fail" role="alert"><AlertTriangle size={14} /><ul class="m-0 grid content-start gap-1 ps-3"><For each={store.parsed.errors}>{(item) => <li>{item}</li>}</For></ul></div>
              </Show>
              <Show when={store.error}><div class={formError} role="alert">{store.error}</div></Show>
              <Show when={store.completed !== null}><div class="flex items-center gap-1.5 text-xs text-ok" role="status"><Check size={14} />{props.tr('Created {count} proxies.', { count: store.completed ?? 0 })}</div></Show>
              <div class="modal-actions">
                <button class={`${sharedButton} gap-[7px]`} type="button" onClick={store.close}>{props.tr('Cancel')}</button>
                <button class={`${sharedButton} gap-1.5`} type="submit" disabled={store.busy || !store.parsed.endpoints.length || store.parsed.errors.length > 0}>
                  <Show when={store.busy} fallback={<Save size={14} />}><LoaderCircle size={14} class="animate-spin" /></Show>
                  {store.busy ? props.tr('Importing…') : props.tr('Create {count} proxies', { count: store.parsed.endpoints.length })}
                </button>
              </div>
            </form>
          </div>
        </div>
      </dialog>
    </>
  );
}
