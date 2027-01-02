import { createEffect, createSignal, For, onCleanup } from 'solid-js';
import { modalLayer } from '../../../lib/ui/modal-layer';
import type { Translate } from '../../../lib/format';
import type { ProvidersStore } from '../providers.store';
import { buttonClass } from '../../../components/ui/button-classes';
import { providerDrawerFullscreen, providerModalHeading, providerModalTitle } from './provider-dialog.classes';

interface ProviderDialogsSolidProps {
  store: ProvidersStore;
  tr: Translate;
}

const cardClass = 'flex min-w-0 flex-col gap-3 rounded-[10px] border border-rule bg-surface p-4';
const cardHeadClass = 'flex min-w-0 items-start justify-between gap-2.5';
const cardTitleClass = 'flex min-w-0 items-center gap-2 text-[14px] font-semibold';
const statusBaseClass = "inline-flex items-center gap-[5px] whitespace-nowrap text-[12px] text-ink-2 before:size-[7px] before:shrink-0 before:rounded-[50%] before:content-['']";

function statusClass(state: string): string {
  const dot = state === 'ok' ? 'before:bg-ok' : state === 'fail' ? 'before:bg-fail' : 'before:bg-[var(--off)]';
  return `${statusBaseClass} ${dot}`;
}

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
    <dialog ref={setDialog} class={`modal modal--drawer ${providerDrawerFullscreen}`} aria-labelledby="provider-test-title" onClose={() => props.store.closeTest()} onCancel={(event) => { event.preventDefault(); props.store.closeTest(); }}>
      <div class="modal-heading drawer-header flex items-start justify-between gap-4 sticky top-0 z-2 m-0 flex-none border-b border-rule bg-surface px-5 py-4"><div><h2 class="m-0 text-[17px] font-semibold tracking-[-0.01em] text-ink" id="provider-test-title">{props.tr('Connection test')}</h2><p class="mt-[3px] text-[12px] text-muted">{props.tr('Test all')}</p></div></div>
      <div class="modal-body">
        <For each={props.store.testRows}>{(row) => <div class={cardClass}><div class={cardHeadClass}><div class={cardTitleClass}>{row.name}</div><span class={statusClass(row.state)}>{row.detail}</span></div></div>}</For>
      </div>
      <div class="modal-actions"><button class={buttonClass()} type="button" onClick={() => void props.store.closeTest()}>{props.tr('Close')}</button><button class={buttonClass('solid')} type="button" onClick={() => void props.store.runAllTests()} disabled={props.store.testRunning}>{props.store.testRunning ? props.tr('Running…') : props.tr('Run again')}</button></div>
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
    <dialog ref={setDialog} class={`modal ${providerDrawerFullscreen}`} role="alertdialog" aria-labelledby="provider-delete-title" onClick={(event) => { if (event.target === dialog()) close(); }} onCancel={(event) => { event.preventDefault(); close(); }}>
      <div class="modal-card">
        <div class={providerModalHeading}><div><h2 class={providerModalTitle} id="provider-delete-title">{props.tr('Delete provider?')}</h2><p class="mt-1 text-xs leading-normal text-muted">{props.tr('This removes {name} and its credentials. Combos referencing it will lose that target.', { name: props.store.deleteTarget?.name ?? props.tr('this provider') })}</p></div><button class="modal-close" type="button" aria-label={props.tr('Close dialog')} onClick={close}>×</button></div>
        <div class="modal-actions"><button class={buttonClass()} type="button" disabled={props.store.deleteBusy} onClick={close}>{props.tr('Cancel')}</button><button class={buttonClass('danger')} type="button" disabled={props.store.deleteBusy} onClick={() => void props.store.confirmDelete()}>{props.store.deleteBusy ? props.tr('Deleting…') : props.tr('Delete provider')}</button></div>
      </div>
    </dialog>
  );
}

export default function ProviderDialogsSolid(props: ProviderDialogsSolidProps) {
  return <><ProviderTestDialog store={props.store} tr={props.tr} /><ProviderDeleteDialog store={props.store} tr={props.tr} /></>;
}
