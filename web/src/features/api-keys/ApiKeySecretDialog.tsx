import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { Copy } from 'lucide-solid';
import { modalLayer } from '../../lib/modal-layer';
import { buttonClass } from '../../components/ui/button-classes';
import { gatewayBaseUrl, type Translate } from '../../lib/format';
import '../../styles/dialog.css';

export interface ApiKeySecretDialogProps {
  tr: Translate;
  open: boolean;
  name: string;
  secret: string;
  onClose: () => void;
  onCopy: () => void;
}

const fieldLabel = 'grid gap-1.5 text-xs text-muted';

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
    <dialog ref={setDialog} open class="modal modal--drawer modal--drawer-overlay max-[720px]:fixed! max-[720px]:inset-0! max-[720px]:m-0! max-[720px]:h-[100dvh]! max-[720px]:max-h-[100dvh]! max-[720px]:w-full! max-[720px]:max-w-none! max-[720px]:rounded-none! max-[720px]:border-0!" aria-labelledby="api-key-secret-title" onCancel={(event) => { event.preventDefault(); props.onClose(); }} onClose={props.onClose}>
      <div class="modal-card drawer-card">
        <div class="modal-heading drawer-header flex items-start justify-between gap-4 sticky top-0 z-2 m-0 flex-none border-b border-rule bg-surface px-5 py-4">
          <div><h2 class="m-0 text-[17px] font-semibold text-ink" id="api-key-secret-title">{props.tr('Key created')}</h2><p class="mt-1 text-xs text-muted">{props.tr('Copy it now — it will not be shown again.')}</p></div>
          <button class={buttonClass('ghost', 'icon')} type="button" aria-label={props.tr('Close')} onClick={props.onClose}>×</button>
        </div>
        <div class="drawer-body grid min-w-0 content-start gap-3.5">
          <div class="flex items-center gap-2 rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-xs text-warn"><span aria-hidden="true">⚠</span><strong>{props.tr('Key created')}</strong></div>
          <label class={fieldLabel}><span>{props.tr('Key name')}</span><input class="h-[var(--control-height)] min-w-0 rounded-control border border-rule bg-surface px-3.5 text-xs text-ink" type="text" value={props.name} readonly /></label>
          <div class={fieldLabel}><span>{props.tr('API key')}</span><div class="flex min-w-0 items-center gap-2 rounded-lg border border-dashed border-rule bg-surface-sunken px-3 py-3"><code class="min-w-0 flex-1 break-all font-mono text-xs text-ink">{props.secret}</code><button class={buttonClass('default', 'sm')} type="button" onClick={props.onCopy}><Copy size={13} aria-hidden="true" />{props.tr('Copy')}</button></div></div>
          <p class="m-0 break-words text-xs leading-relaxed text-muted">{props.tr('Set Base URL')}: <code class="font-mono">{gatewayBaseUrl()}</code> · {props.tr('Pass the key as a Bearer token')}: <code class="font-mono">Authorization: Bearer &lt;key&gt;</code></p>
          <div class="modal-actions">
            <button class={buttonClass('solid')} type="button" onClick={props.onClose}>{props.tr('I saved the key')}</button>
          </div>
        </div>
      </div>
    </dialog>
  </Show>;
}
