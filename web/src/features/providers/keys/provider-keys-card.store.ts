import { createEffect, createSignal, onCleanup } from 'solid-js';
import { providerApi } from '../../../lib/api';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import type { Locale } from '../../../lib/i18n';
import type { Provider, ProviderKey } from '../../../lib/types';
import { modalLayer } from '../../../lib/ui/modal-layer';

export interface ProviderKeysCardSolidProps {
  provider: Provider;
  tr: Translate;
  locale: Locale;
  credentialType?: ProviderKey['credential_type'];
  refreshToken?: number;
  onProviderChanged: () => void;
  onAddKey?: () => void;
}

export function createProviderKeysCardStore(props: ProviderKeysCardSolidProps) {
  const [keys, setKeys] = createSignal<ProviderKey[]>([]);
  const [keyToRemove, setKeyToRemove] = createSignal<ProviderKey | null>(null);
  const [nextCursor, setNextCursor] = createSignal<string | null>(null);
  const [pageCursors, setPageCursors] = createSignal<Array<string | null>>([null]);
  const [loading, setLoading] = createSignal(true);
  const [errorMessage, setErrorMessage] = createSignal('');
  const [busyId, setBusyId] = createSignal('');
  const [deletingId, setDeletingId] = createSignal('');
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let generation = 0;
  let loadedProviderId = '';
  let lastRefreshToken = 0;
  let lastApiKeyCount: number | undefined;
  let layer: ReturnType<typeof modalLayer> | undefined;

  const accounts = () => props.credentialType === 'oauth';

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    const options = { open: keyToRemove() !== null, handleDismiss: !deletingId(), appendToBody: false };
    if (!layer) layer = modalLayer(element, options);
    else layer.update(options);
    element.dataset.preventClose = deletingId() ? 'true' : 'false';
  });
  onCleanup(() => { generation += 1; layer?.destroy(); });

  createEffect(() => {
    const current = props.provider;
    const refreshToken = props.refreshToken ?? 0;
    if (current.id !== loadedProviderId
      || (refreshToken !== 0 && refreshToken !== lastRefreshToken)
      || (current.api_key_count !== undefined && lastApiKeyCount !== undefined && current.api_key_count !== lastApiKeyCount)) {
      loadedProviderId = current.id;
      lastRefreshToken = refreshToken;
      lastApiKeyCount = current.api_key_count;
      setPageCursors([null]);
      setNextCursor(null);
      setBusyId('');
      setDeletingId('');
      void load();
    } else if (lastApiKeyCount === undefined && current.api_key_count !== undefined) {
      lastApiKeyCount = current.api_key_count;
    }
  });

  async function load(): Promise<void> {
    const providerId = props.provider.id;
    const currentGeneration = ++generation;
    const cursor = pageCursors()[pageCursors().length - 1] ?? undefined;
    const credentialType = props.credentialType;
    setLoading(true);
    try {
      const page = credentialType
        ? await providerApi.providerKeys(providerId, cursor, 50, credentialType)
        : await providerApi.providerKeys(providerId, cursor, 50);
      if (currentGeneration !== generation) return;
      setKeys(page.keys);
      setNextCursor(page.next_cursor ?? null);
      setErrorMessage('');
    } catch (error) {
      if (currentGeneration === generation) setErrorMessage(localizedError(error, credentialType === 'oauth' ? 'Could not load connected accounts.' : 'Could not load provider keys.', props.tr));
    } finally {
      if (currentGeneration === generation) setLoading(false);
    }
  }

  async function nextPage(): Promise<void> {
    const cursor = nextCursor();
    if (!cursor || loading()) return;
    setPageCursors((current) => [...current, cursor]);
    await load();
  }
  async function previousPage(): Promise<void> {
    if (pageCursors().length <= 1 || loading()) return;
    setPageCursors((current) => current.slice(0, -1));
    await load();
  }
  async function renameKey(key: ProviderKey, name: string): Promise<void> {
    if (busyId()) return;
    setBusyId(key.id);
    setErrorMessage('');
    try { await providerApi.updateProviderKey(props.provider.id, key.id, { name }); await load(); }
    catch (error) { setErrorMessage(localizedError(error, props.credentialType === 'oauth' ? 'Update failed' : 'Could not update this provider key.', props.tr)); }
    finally { setBusyId(''); }
  }
  async function toggleKey(key: ProviderKey, enabled: boolean): Promise<void> {
    if (busyId()) return;
    setBusyId(key.id);
    setErrorMessage('');
    try { await providerApi.updateProviderKey(props.provider.id, key.id, { enabled }); await load(); }
    catch (error) { setErrorMessage(localizedError(error, props.credentialType === 'oauth' ? 'Update failed' : 'Could not update this provider key.', props.tr)); }
    finally { setBusyId(''); }
  }
  async function reorderKey(key: ProviderKey, delta: number): Promise<void> {
    if (busyId() || !delta) return;
    const step = delta > 0 ? 1 : -1;
    let remaining = Math.abs(delta);
    setBusyId(key.id);
    setErrorMessage('');
    try {
      while (remaining > 0) {
        const list = keys();
        const index = list.findIndex((item) => item.id === key.id);
        const neighbor = list[index + step];
        if (index < 0 || !neighbor) break;
        await providerApi.swapProviderKeyOrder(props.provider.id, key.id, neighbor.id);
        setKeys((current) => current.with(index, neighbor).with(index + step, key));
        remaining -= 1;
      }
      await load();
    } catch (error) {
      setErrorMessage(localizedError(error, 'Could not change the fallback order.', props.tr));
      await load();
    } finally { setBusyId(''); }
  }
  function askRemove(key: ProviderKey): void { if (!deletingId()) setKeyToRemove(key); }
  async function confirmRemove(): Promise<void> {
    const key = keyToRemove();
    if (!key || deletingId()) return;
    setDeletingId(key.id);
    setErrorMessage('');
    try {
      await providerApi.deleteProviderKey(props.provider.id, key.id);
      setKeys((current) => current.filter((item) => item.id !== key.id));
      if (!keys().length && pageCursors().length > 1) setPageCursors((current) => current.slice(0, -1));
      setKeyToRemove(null);
      await load();
      props.onProviderChanged();
    } catch (error) {
      setErrorMessage(localizedError(error, props.credentialType === 'oauth' ? 'Could not disconnect account.' : 'Could not remove this provider key.', props.tr));
    } finally { setDeletingId(''); }
  }

  return {
    keys,
    keyToRemove,
    setKeyToRemove,
    nextCursor,
    pageCursors,
    loading,
    errorMessage,
    busyId,
    deletingId,
    dialog,
    setDialog,
    accounts,
    load,
    nextPage,
    previousPage,
    renameKey,
    toggleKey,
    reorderKey,
    askRemove,
    confirmRemove,
  };
}
