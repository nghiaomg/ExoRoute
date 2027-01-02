import { createEffect, createSignal, onCleanup } from 'solid-js';
import { providerApi } from '../../../lib/api';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import type { Provider, ProviderKey } from '../../../lib/types';
import { modalLayer } from '../../../lib/ui/modal-layer';

export interface ProviderKeyManagerDialogSolidProps {
  getOpen: () => boolean;
  getProvider: () => Provider;
  tr: Translate;
  onClose: () => void;
  onProviderChanged: () => void;
}

export function createProviderKeyManagerDialogStore(props: ProviderKeyManagerDialogSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  const [keys, setKeys] = createSignal<ProviderKey[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [newKey, setNewKey] = createSignal('');
  const [error, setError] = createSignal('');
  let layer: ReturnType<typeof modalLayer> | undefined;
  let generation = 0;

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    const options = { open: props.getOpen(), handleDismiss: true, appendToBody: false };
    if (!layer) layer = modalLayer(element, options);
    else layer.update(options);
  });
  createEffect(() => {
    const open = props.getOpen();
    const provider = props.getProvider();
    if (open) void load(provider);
  });
  onCleanup(() => { generation += 1; layer?.destroy(); });

  async function load(provider = props.getProvider()): Promise<void> {
    const current = ++generation;
    setLoading(true);
    setError('');
    try {
      const result = provider.capabilities?.oauth_accounts
        ? await providerApi.providerKeys(provider.id, undefined, undefined, 'api_key')
        : await providerApi.providerKeys(provider.id);
      if (current === generation) setKeys(result.keys);
    } catch (cause) {
      if (current === generation) setError(localizedError(cause, 'Could not load keys', props.tr));
    } finally {
      if (current === generation) setLoading(false);
    }
  }

  async function addKey(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const value = newKey().trim();
    if (!value || busy()) return;
    setBusy(true);
    setError('');
    try {
      const result = await providerApi.createProviderKey(props.getProvider().id, undefined, value);
      setNewKey('');
      await load();
      props.onProviderChanged();
      setError(result.test_passed ? '' : props.tr('Key added — test {status}', { status: result.status ?? 'failed' }));
    } catch (cause) {
      setError(localizedError(cause, 'Could not add key', props.tr));
    } finally { setBusy(false); }
  }

  async function removeKey(key: ProviderKey): Promise<void> {
    if (busy()) return;
    setBusy(true);
    setError('');
    try {
      await providerApi.deleteProviderKey(props.getProvider().id, key.id);
      await load();
      props.onProviderChanged();
    } catch (cause) {
      setError(localizedError(cause, 'Could not remove key', props.tr));
    } finally { setBusy(false); }
  }

  function close(): void { if (!busy()) props.onClose(); }

  return {
    setDialog,
    keys,
    loading,
    busy,
    newKey,
    setNewKey,
    error,
    addKey,
    removeKey,
    close,
  };
}
