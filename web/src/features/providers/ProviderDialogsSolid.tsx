import { createEffect, createSignal, For, onCleanup } from 'solid-js';
import { modalLayer } from '../../lib/modal-layer';
import type { Translate } from '../../lib/format';
import type { ProvidersStore } from './providers.store';

interface ProviderDialogsSolidProps {
  store: ProvidersStore;
  tr: Translate;
}

const mobileFullscreen = 'max-[720px]:fixed! max-[720px]:inset-0! max-[720px]:m-0! max-[720px]:h-[100dvh]! max-[720px]:max-h-[100dvh]! max-[720px]:w-full! max-[720px]:max-w-none! max-[720px]:rounded-none! max-[720px]:border-0!';

function ProviderTestDialog(props: ProviderDialogsSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;
  createEffect(() => {
    const element = dialog();
    if (!element) return;
    const options = { open: props.store.testOpen, handleDismiss: true, appendToBody: false };
    if (!layer) layer = modalLayer(element, options);
    else layer.update(options);
  });
  onCleanup(() => layer?.destroy());

  return (
    <dialog ref={setDialog} class={`modal modal--drawer ${mobileFullscreen}`} aria-labelledby="provider-test-title" onClose={() => props.store.closeTest()} onCancel={(event) => { event.preventDefault(); props.store.closeTest(); }}>
      <div class="modal-head"><div><h2 id="provider-test-title">{props.tr('Connection test')}</h2><p>{props.tr('Test all')}</p></div></div>
      <div class="modal-body">
        <For each={props.store.testRows}>{(row) => <div class="card"><div class="card-head"><div class="card-title">{row.name}</div><span class={`status ${row.state === 'ok' ? 'status--ok' : row.state === 'fail' ? 'status--fail' : ''}`}>{row.detail}</span></div></div>}</For>
      </div>
      <div class="modal-actions"><button class="btn" type="button" onClick={() => void props.store.closeTest()}>{props.tr('Close')}</button><button class="btn btn--solid" type="button" onClick={() => void props.store.runAllTests()} disabled={props.store.testRunning}>{props.store.testRunning ? props.tr('Running…') : props.tr('Run again')}</button></div>
    </dialog>
  );
}

function ProviderDeleteDialog(props: ProviderDialogsSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;
  createEffect(() => {
    const element = dialog();
    if (!element) return;
    const options = { open: props.store.deleteOpen, handleDismiss: false, appendToBody: false };
    if (!layer) layer = modalLayer(element, options);
    else layer.update(options);
    element.dataset.preventClose = props.store.deleteBusy ? 'true' : 'false';
  });
  onCleanup(() => layer?.destroy());

  function close(): void {
    if (!props.store.deleteBusy) props.store.deleteOpen = false;
  }

  return (
    <dialog ref={setDialog} class={`modal ${mobileFullscreen}`} role="alertdialog" aria-labelledby="provider-delete-title" onClick={(event) => { if (event.target === dialog()) close(); }} onCancel={(event) => { event.preventDefault(); close(); }}>
      <div class="modal-card">
        <div class="modal-heading"><div><h2 class="modal-title" id="provider-delete-title">{props.tr('Delete provider?')}</h2><p class="mt-1 text-xs leading-normal text-muted">{props.tr('This removes {name} and its credentials. Combos referencing it will lose that target.', { name: props.store.deleteTarget?.name ?? props.tr('this provider') })}</p></div><button class="modal-close" type="button" aria-label={props.tr('Close dialog')} onClick={close}>×</button></div>
        <div class="modal-actions"><button class="btn" type="button" disabled={props.store.deleteBusy} onClick={close}>{props.tr('Cancel')}</button><button class="btn btn--danger" type="button" disabled={props.store.deleteBusy} onClick={() => void props.store.confirmDelete()}>{props.store.deleteBusy ? props.tr('Deleting…') : props.tr('Delete provider')}</button></div>
      </div>
    </dialog>
  );
}

export default function ProviderDialogsSolid(props: ProviderDialogsSolidProps) {
  return <><ProviderTestDialog store={props.store} tr={props.tr} /><ProviderDeleteDialog store={props.store} tr={props.tr} /></>;
}
