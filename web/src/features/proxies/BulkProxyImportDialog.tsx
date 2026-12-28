import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { AlertTriangle, Check, LoaderCircle, Save } from 'lucide-solid';
import { modalLayer } from '../../lib/modal-layer';
import type { Translate } from '../../lib/format';
import { createBulkProxyImportStore } from './bulk-import.store';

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
      <button class="shared-button button-control button-custom button-size-default btn" type="button" onClick={store.openDialog}><span class="button-icon"><svg class="icon"><use href="#i-import" /></svg></span><span class="button-label">{props.tr('Bulk add')}</span></button>
      <dialog ref={setDialog} class="modal modal--drawer modal--drawer-overlay" aria-labelledby="bulk-proxy-title" onClick={closeFromEvent} onCancel={(event) => { event.preventDefault(); if (!store.busy) store.close(); }} onClose={store.close}>
        <div class="modal-card drawer-card">
          <div class="modal-heading drawer-header">
            <div><h2 class="modal-title" id="bulk-proxy-title">{props.tr('Bulk add proxies')}</h2></div>
            <button class="shared-button button-control button-custom button-size-default modal-close" type="button" data-close-modal aria-label={props.tr('Close dialog')}>×</button>
          </div>
          <div class="drawer-body">
            <form class="modal-form" onSubmit={(event) => { event.preventDefault(); void store.importAll(); }}>
              <p class="modal-description">{props.tr('Paste one proxy address per line. Bare host:port uses HTTP; http:// and https:// are also accepted. Lines beginning with # are ignored.')}</p>
              <label class="field"><span>{props.tr('Proxy name prefix')}</span><input class="input" value={store.namePrefix} placeholder={props.tr('Proxy pool')} disabled={store.busy} maxLength={80} onInput={(event) => { store.namePrefix = event.currentTarget.value; }} /></label>
              <label class="field"><span>{props.tr('Proxy list')}</span><textarea class="box-border! min-h-[170px] w-full resize-y rounded-[10px] border border-[var(--rule)] bg-surface p-3 font-mono text-xs leading-relaxed text-ink placeholder:text-muted focus:border-accent focus:outline-none" value={store.text} rows={9} placeholder={'10.0.0.1:8080\nhttps://proxy.example:8443 # backup'} spellcheck={false} disabled={store.busy} onInput={(event) => { store.text = event.currentTarget.value; }} /></label>
              <Show when={store.parsed.errors.length} fallback={<p class="m-0 text-[11px] text-muted">{props.tr('{count} valid endpoints will create individual proxy groups.', { count: store.parsed.endpoints.length })}</p>}>
                <div class="flex gap-2 rounded-[10px] border border-[var(--fail)]/40 bg-[var(--fail)]/10 p-2.5 text-xs text-[var(--fail)]" role="alert"><AlertTriangle size={14} /><ul class="m-0 grid content-start gap-1 ps-3"><For each={store.parsed.errors}>{(item) => <li>{item}</li>}</For></ul></div>
              </Show>
              <Show when={store.error}><div class="form-error" role="alert">{store.error}</div></Show>
              <Show when={store.completed !== null}><div class="flex items-center gap-1.5 text-xs text-[var(--ok)]" role="status"><Check size={14} />{props.tr('Created {count} proxies.', { count: store.completed ?? 0 })}</div></Show>
              <div class="modal-actions">
                <button class="shared-button button-control button-secondary button-size-default secondary-button" type="button" onClick={store.close}>{props.tr('Cancel')}</button>
                <button class="shared-button button-control button-primary button-size-default primary-button inline-flex items-center gap-1.5" type="submit" disabled={store.busy || !store.parsed.endpoints.length || store.parsed.errors.length > 0}>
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
