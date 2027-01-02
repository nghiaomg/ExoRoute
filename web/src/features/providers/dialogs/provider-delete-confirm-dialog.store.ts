import { createEffect, createSignal, onCleanup } from 'solid-js';
import { providerApi } from '../../../lib/api';
import type { Translate } from '../../../lib/format';
import type { Provider } from '../../../lib/types';
import { modalLayer } from '../../../lib/ui/modal-layer';
import { showDashboardToast } from '../../../lib/ui/dashboard-ui';

export interface ProviderDeleteConfirmDialogSolidProps {
  getOpen: () => boolean;
  getProvider: () => Provider | null;
  tr: Translate;
  onClose: () => void;
  onDeleted: () => void;
}

export function createProviderDeleteConfirmDialogStore(props: ProviderDeleteConfirmDialogSolidProps) {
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

  return {
    dialog,
    setDialog,
    busy,
    confirm,
    close,
  };
}
