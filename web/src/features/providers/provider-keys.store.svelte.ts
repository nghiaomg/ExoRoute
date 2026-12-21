import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { Provider, ProviderKey } from '../../lib/types';

export function createProviderKeysStore(getTr: () => Translate, getProvider: () => Provider, getRefreshToken: () => number, onProviderChanged: () => void, getCredentialType: () => ProviderKey['credential_type'] = () => undefined) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const KEY_PAGE_SIZE = 50;
  const provider = (): Provider => getProvider();
    let keys = $state<ProviderKey[]>([]);
    let keyToRemove = $state<ProviderKey | null>(null);
    let nextCursor = $state<string | null>(null);
    let pageCursors = $state<Array<string | null>>([null]);
    let loading = $state(true);
    let errorMessage = $state('');
    let busyId = $state('');
    let deletingId = $state('');
    let generation = 0;
    let loadedProviderId = '';
    let lastRefreshToken = 0;
    let lastApiKeyCount: number | undefined = undefined;

    const isFreebuff = $derived(provider()?.id === 'freebuff' || provider()?.adapter_id === 'freebuff');

    async function load(): Promise<void> {
      const providerId = provider().id;
      const currentGeneration = ++generation;
      const cursor = pageCursors[pageCursors.length - 1] ?? undefined;
      loading = true;
      const credentialType = getCredentialType();
      try {
        const page = credentialType ? await providerApi.providerKeys(providerId, cursor, KEY_PAGE_SIZE, credentialType) : await providerApi.providerKeys(providerId, cursor, KEY_PAGE_SIZE);
        if (currentGeneration !== generation) return;
        keys = page.keys;
        nextCursor = page.next_cursor ?? null;
        errorMessage = '';
      } catch (error) {
        if (currentGeneration === generation) {
          errorMessage = localizedError(error, credentialType === 'oauth' ? 'Could not load connected accounts.' : 'Could not load provider keys.', tr);
        }
      } finally {
        if (currentGeneration === generation) loading = false;
      }
    }

    async function nextPage(): Promise<void> {
      if (!nextCursor || loading) return;
      pageCursors = [...pageCursors, nextCursor];
      await load();
    }

    async function previousPage(): Promise<void> {
      if (pageCursors.length <= 1 || loading) return;
      pageCursors = pageCursors.slice(0, -1);
      await load();
    }

    async function renameKey(key: ProviderKey, name: string): Promise<void> {
      if (busyId) return;
      busyId = key.id;
      errorMessage = '';
      try {
        await providerApi.updateProviderKey(provider().id, key.id, { name });
        await load();
      } catch (error) {
        errorMessage = localizedError(error, getCredentialType() === 'oauth' ? 'Update failed' : 'Could not update this provider key.', tr);
      } finally {
        busyId = '';
      }
    }

    async function toggleKey(key: ProviderKey, enabled: boolean): Promise<void> {
      if (busyId) return;
      busyId = key.id;
      errorMessage = '';
      try {
        await providerApi.updateProviderKey(provider().id, key.id, { enabled });
        await load();
      } catch (error) {
        errorMessage = localizedError(error, getCredentialType() === 'oauth' ? 'Update failed' : 'Could not update this provider key.', tr);
      } finally {
        busyId = '';
      }
    }

    async function moveKey(key: ProviderKey, direction: -1 | 1): Promise<void> {
      await reorderKey(key, direction);
    }

    async function reorderKey(key: ProviderKey, delta: number): Promise<void> {
      if (busyId || !delta) return;
      const step = delta > 0 ? 1 : -1;
      let remaining = Math.abs(delta);
      busyId = key.id;
      errorMessage = '';
      try {
        while (remaining > 0) {
          const index = keys.findIndex((item) => item.id === key.id);
          const neighbor = keys[index + step];
          if (index < 0 || !neighbor) break;
          await providerApi.swapProviderKeyOrder(provider().id, key.id, neighbor.id);
          keys = keys.with(index, neighbor).with(index + step, key);
          remaining -= 1;
        }
        await load();
      } catch (error) {
        errorMessage = localizedError(error, 'Could not change the fallback order.', tr);
        await load();
      } finally {
        busyId = '';
      }
    }

    function remove(key: ProviderKey): void {
      if (deletingId) return;
      keyToRemove = key;
    }

    async function confirmRemove(): Promise<void> {
      if (!keyToRemove || deletingId) return;
      const key = keyToRemove;
      deletingId = key.id;
      errorMessage = '';
      try {
        await providerApi.deleteProviderKey(provider().id, key.id);
        keys = keys.filter((item) => item.id !== key.id);
        if (!keys.length && pageCursors.length > 1) pageCursors = pageCursors.slice(0, -1);
        keyToRemove = null;
        await load();
        onProviderChanged();
      } catch (error) {
        errorMessage = localizedError(error, getCredentialType() === 'oauth' ? 'Could not disconnect account.' : 'Could not remove this provider key.', tr);
      } finally {
        deletingId = '';
      }
    }
    function syncProvider(): void { const current = provider(); const refreshToken = getRefreshToken(); if (current.id !== loadedProviderId || (getRefreshToken() !== 0 && getRefreshToken() !== lastRefreshToken) || (current.api_key_count !== undefined && lastApiKeyCount !== undefined && current.api_key_count !== lastApiKeyCount)) { loadedProviderId = current.id; lastRefreshToken = getRefreshToken(); lastApiKeyCount = current.api_key_count; pageCursors = [null]; nextCursor = null; busyId = ''; deletingId = ''; loading = true; void load(); } else if (lastApiKeyCount === undefined && current.api_key_count !== undefined) { lastApiKeyCount = current.api_key_count; } }
  function mount() { syncProvider(); return () => dispose(); }
  function dispose() { generation += 1; }
  return { mount, dispose, syncProvider, load, nextPage, previousPage, renameKey, toggleKey, moveKey, reorderKey, remove, confirmRemove, get keys() { return keys; }, set keys(value: typeof keys) { keys = value; }, get keyToRemove() { return keyToRemove; }, set keyToRemove(value: typeof keyToRemove) { keyToRemove = value; }, get nextCursor() { return nextCursor; }, set nextCursor(value: typeof nextCursor) { nextCursor = value; }, get pageCursors() { return pageCursors; }, set pageCursors(value: typeof pageCursors) { pageCursors = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get busyId() { return busyId; }, set busyId(value: typeof busyId) { busyId = value; }, get deletingId() { return deletingId; }, set deletingId(value: typeof deletingId) { deletingId = value; }, get isFreebuff() { return isFreebuff; }, KEY_PAGE_SIZE };
}

export type ProviderKeysStore = ReturnType<typeof createProviderKeysStore>;
