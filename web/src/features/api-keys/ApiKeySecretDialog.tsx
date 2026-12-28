import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { Copy } from 'lucide-solid';
import { modalLayer } from '../../lib/modal-layer';
import type { Translate } from '../../lib/format';

export interface ApiKeySecretDialogProps {
  tr: Translate;
  open: boolean;
  name: string;
  secret: string;
  onClose: () => void;
  onCopy: () => void;
}

export default function ApiKeySecretDialog(props: ApiKeySecretDialogProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;

  createEffect(() => {
    const open = props.open;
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

  return <Show when={props.open}>
    <dialog ref={setDialog} open class="modal modal--wide max-w-[560px]" aria-labelledby="api-key-secret-title" onCancel={(event) => { event.preventDefault(); props.onClose(); }} onClose={props.onClose}>
      <div class="modal-card grid min-w-0 content-start">
        <div class="modal-heading flex items-start justify-between gap-4 px-5 pt-[18px]">
          <div><h2 class="m-0 text-[17px] font-semibold text-ink" id="api-key-secret-title">{props.tr('Key created')}</h2><p class="mt-1 text-xs text-muted">{props.tr('Copy it now — it will not be shown again.')}</p></div>
          <button class="grid size-8 shrink-0 place-items-center rounded-lg border-0 bg-transparent text-muted hover:bg-surface-sunken" type="button" aria-label={props.tr('Close')} onClick={props.onClose}>×</button>
        </div>
        <div class="grid min-w-0 gap-[14px] px-5 py-5">
          <div class="mb-3 flex items-center gap-2 rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-xs text-warn"><span aria-hidden="true">⚠</span><strong>{props.tr('Key created')}</strong></div>
          <label class="grid gap-[6px] text-xs text-muted"><span>{props.tr('Key name')}</span><input class="box-border! h-[var(--control-height)] min-w-0 rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 text-xs text-ink" type="text" value={props.name} readonly /></label>
          <div class="grid gap-[6px] text-xs text-muted"><span>{props.tr('API key')}</span><div class="flex min-w-0 items-center gap-2 rounded-lg border border-dashed border-[var(--rule)] bg-surface-sunken px-3 py-[11px]"><code class="min-w-0 flex-1 break-all font-mono text-xs text-ink">{props.secret}</code><button class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border-0 bg-ink! px-3 text-xs font-medium text-surface! hover:opacity-90" type="button" onClick={props.onCopy}><Copy size={13} aria-hidden="true" />{props.tr('Copy')}</button></div></div>
          <p class="m-0 break-words text-xs leading-relaxed text-muted">{props.tr('Set Base URL')}: <code class="font-mono">http://127.0.0.1:8686/v1</code> · {props.tr('Pass the key as a Bearer token')}: <code class="font-mono">Authorization: Bearer &lt;key&gt;</code></p>
        </div>
        <div class="mt-3 flex justify-end border-t border-[var(--rule)] px-5 py-3"><button class="inline-flex min-h-9 items-center justify-center rounded-lg border-0 bg-ink! px-4 text-xs font-medium text-surface! hover:opacity-90" type="button" onClick={props.onClose}>{props.tr('I saved the key')}</button></div>
      </div>
    </dialog>
  </Show>;
}
