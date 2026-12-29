import { Show, createEffect, onCleanup, createSignal } from 'solid-js';
import { Portal } from 'solid-js/web';
import { copyText } from '../../lib/clipboard';
import { noteDialogClosed, noteDialogOpened, showDashboardToast } from '../../lib/dashboard-ui';
import { modalLayer } from '../../lib/modal-layer';
import type { Translate } from '../../lib/format';
import '../../styles/dialog.css';

interface DiagnosticPreviewSolidProps {
  tr: Translate;
  report: string;
  open: boolean;
  onClose: () => void;
}

export default function DiagnosticPreviewSolid(props: DiagnosticPreviewSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();

  createEffect(() => {
    if (!props.open) return;
    noteDialogOpened();
    onCleanup(() => noteDialogClosed());
  });

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    const layer = modalLayer(element, { open: props.open, handleDismiss: false });
    onCleanup(() => layer.destroy());
  });

  async function copy(): Promise<void> {
    try {
      if (!(await copyText(props.report))) throw new Error('clipboard unavailable');
      showDashboardToast(props.tr('Diagnostic bundle copied'));
    } catch {
      showDashboardToast(props.tr('Copy failed'));
    }
  }

  function closeFromEvent(event: MouseEvent): void {
    const element = dialog();
    const target = event.target as HTMLElement | null;
    if (event.target === element || target?.closest('[data-close-modal]')) {
      event.stopPropagation();
      props.onClose();
    }
  }

  return (
    <Show when={props.open}>
      <Portal>
        <dialog
          ref={setDialog}
          class="modal modal--drawer modal--drawer-overlay max-[720px]:fixed max-[720px]:inset-0 max-[720px]:m-0 max-[720px]:h-dvh max-[720px]:max-h-dvh max-[720px]:w-full max-[720px]:max-w-none max-[720px]:rounded-none max-[720px]:border-0"
          data-drawer="true"
          role="dialog"
          aria-labelledby="diagnostic-preview-title"
          onClick={closeFromEvent}
          onCancel={(event) => { event.preventDefault(); props.onClose(); }}
        >
          <div class="modal-card drawer-card">
            <div class="modal-heading drawer-header">
              <div><h2 class="modal-title" id="diagnostic-preview-title">{props.tr('Diagnostic bundle')}</h2></div>
              <button class="modal-close shared-button button-size-default" type="button" data-close-modal aria-label={props.tr('Close dialog')}>×</button>
            </div>
            <div class="drawer-body">
              <div class="grid gap-2.5">
                <p class="m-0 text-xs text-muted">🔒 {props.tr('No secrets are included in this report.')}</p>
                <pre class="max-h-85 overflow-auto whitespace-pre-wrap wrap-anywhere rounded-lg border border-rule bg-surface-sunken p-3 font-mono text-xs leading-relaxed"><code>{props.report}</code></pre>
                <div class="flex flex-wrap justify-end gap-2">
                  <button class="shared-button button-size-default" type="button" onClick={props.onClose}>{props.tr('Close')}</button>
                  <button class="shared-button button-size-default" type="button" onClick={() => void copy()}>{props.tr('Copy diagnostic bundle')}</button>
                </div>
              </div>
            </div>
          </div>
        </dialog>
      </Portal>
    </Show>
  );
}
