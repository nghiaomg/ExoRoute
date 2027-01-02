import { createEffect, createSignal, onCleanup } from 'solid-js';
import { LoaderCircle } from 'lucide-solid';
import { providerApi } from '../../../lib/api';
import type { Translate } from '../../../lib/format';
import type { Provider } from '../../../lib/types';
import { modalLayer } from '../../../lib/ui/modal-layer';
import { showDashboardToast } from '../../../lib/ui/dashboard-ui';
import { buttonClass } from '../../../components/ui/button-classes';

interface ProviderDeleteConfirmDialogSolidProps {
  getOpen: () => boolean;
  getProvider: () => Provider | null;
  tr: Translate;
  onClose: () => void;
  onDeleted: () => void;
}

export default function ProviderDeleteConfirmDialogSolid(props: ProviderDeleteConfirmDialogSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  const [busy, setBusy] = createSignal(false);
  let layer: ReturnType<typeof modalLayer> | undefined;
  createEffect(() => {
    const element = dialog();
    if (!element) return;
    const options = { open: props.getOpen(), handleDismiss: false, appendToBody: false };
    if (!layer) layer = modalLayer(element, options);
    else layer.update(options);
    element.dataset.preventClose = busy() ? 'true' : 'false';
  });
  onCleanup(() => layer?.destroy());

  async function confirm(): Promise<void> {
    const provider = props.getProvider();
    if (!provider || busy()) return;
    setBusy(true);
    try {
      await providerApi.deleteProvider(provider.id);
      showDashboardToast(props.tr('Provider "{name}" deleted', { name: provider.name }));
      props.onClose();
      props.onDeleted();
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : props.tr('Could not delete provider'));
    } finally { setBusy(false); }
  }

  function close(): void { if (!busy()) props.onClose(); }

  return (
    <dialog ref={setDialog} class="modal" role="alertdialog" aria-labelledby="provider-detail-delete-title" onClick={(event) => { if (event.target === dialog()) close(); }} onCancel={(event) => { event.preventDefault(); close(); }}>
      <div class="modal-heading"><div><h2 id="provider-detail-delete-title">{props.tr('Delete provider?')}</h2><p>{props.tr('This removes {name} and its credentials. Combos referencing it will lose that target.', { name: props.getProvider()?.name ?? props.tr('this provider') })}</p></div></div>
      <div class="modal-actions"><button class={buttonClass()} type="button" disabled={busy()} onClick={close}>{props.tr('Cancel')}</button><button class={buttonClass('danger')} type="button" disabled={busy()} onClick={() => void confirm()}>{busy() ? <LoaderCircle size={14} class="animate-spin" /> : null}{busy() ? props.tr('Deleting…') : props.tr('Delete provider')}</button></div>
    </dialog>
  );
}
