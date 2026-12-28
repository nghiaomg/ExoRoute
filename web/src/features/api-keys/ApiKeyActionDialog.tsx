import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { modalLayer } from '../../lib/modal-layer';
import type { Translate } from '../../lib/format';

export interface ApiKeyActionDialogProps {
  tr: Translate;
  open: () => boolean;
  title: () => string;
  description: () => string;
  actionLabel: () => string;
  danger?: boolean;
  busy: () => boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export default function ApiKeyActionDialog(props: ApiKeyActionDialogProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;
  createEffect(() => {
    const open = props.open();
    const element = dialog();
    if (!element) return;
    if (!open) {
      layer?.update({ open: false, syncModal: false, handleDismiss: false, appendToBody: false });
      layer?.destroy();
      layer = undefined;
      return;
    }
    layer?.destroy();
    const activeLayer = modalLayer(element, { open: true, syncModal: false, handleDismiss: false, appendToBody: false });
    layer = activeLayer;
    onCleanup(() => {
      activeLayer.update({ open: false, syncModal: false, handleDismiss: false, appendToBody: false });
      activeLayer.destroy();
      if (layer === activeLayer) layer = undefined;
    });
  });
  onCleanup(() => layer?.destroy());

  return <Show when={props.open()}>
    <dialog ref={setDialog} open class="modal w-[min(520px,calc(100vw-32px))]" aria-labelledby="api-key-action-title" onCancel={(event) => { event.preventDefault(); props.onClose(); }} onClose={props.onClose}>
      <div class="grid min-w-0 gap-4 p-5">
        <div class="flex items-start justify-between gap-4"><div><h2 class="m-0 text-base font-semibold text-ink" id="api-key-action-title">{props.title()}</h2><p class="mt-1 text-sm text-muted">{props.description()}</p></div><button class="grid size-8 shrink-0 place-items-center rounded-lg border-0 bg-transparent text-muted hover:bg-surface-sunken" type="button" aria-label={props.tr('Close')} onClick={props.onClose}>×</button></div>
        <div class="flex flex-wrap justify-end gap-2 border-t border-[var(--rule)] pt-3">
          <button class="inline-flex min-h-9 items-center rounded-lg border border-[var(--rule)] bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-sunken" type="button" onClick={props.onClose}>{props.tr('Cancel')}</button>
          <button class={`inline-flex min-h-9 items-center rounded-lg border border-transparent px-3 text-xs font-medium text-white! disabled:opacity-55 ${props.danger ? 'bg-fail! hover:opacity-90' : 'bg-ink! hover:opacity-90'}`} type="button" disabled={props.busy()} onClick={props.onConfirm}>{props.actionLabel()}</button>
        </div>
      </div>
    </dialog>
  </Show>;
}
