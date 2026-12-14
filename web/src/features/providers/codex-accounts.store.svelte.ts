import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { ProviderKey } from '../../lib/types';

export function createCodexAccountsStore(getTr: () => Translate, getProviderId: () => string, getRefreshToken: () => number, onChanged: () => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
    let keys = $state<ProviderKey[]>([]);
    let keyToRemove = $state<ProviderKey | null>(null);
    let nextCursor = $state<string | null>(null);
    let pageCursors = $state<Array<string | null>>([null]);
    const KEY_PAGE_SIZE = 50;

    let loading = $state(true);
    let errorMessage = $state('');
    let busyId = $state('');
    let deletingId = $state('');
    let generation = 0;
    let loadedProviderId = '';
    let lastRefreshToken = -1;


    async function load(): Promise<void> {
      const currentGeneration = ++generation;
      const cursor = pageCursors[pageCursors.length - 1] ?? undefined;
      loading = true;
      try {
        const keyPage = await providerApi.providerKeys(getProviderId(), cursor, KEY_PAGE_SIZE);
        if (currentGeneration !== generation) return;
        keys = keyPage.keys;
        nextCursor = keyPage.next_cursor ?? null;
        errorMessage = '';
      } catch (error) {
        if (currentGeneration === generation) {
          errorMessage = localizedError(error, 'Could not load connected accounts.', tr);
        }
      } finally {
        if (currentGeneration === generation) {
          loading = false;
        }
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

    async function toggleKey(key: ProviderKey, enabled: boolean): Promise<void> {
      if (busyId) return;
      busyId = key.id;
      errorMessage = '';
      try {
        await providerApi.updateProviderKey(getProviderId(), key.id, { enabled });
        keys = keys.with(keys.findIndex((item) => item.id === key.id), { ...key, enabled });
        onChanged();
      } catch (error) {
        errorMessage = localizedError(error, 'Could not update this provider key.', tr);
      } finally {
        busyId = '';
      }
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
          await providerApi.swapProviderKeyOrder(getProviderId(), key.id, neighbor.id);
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
      try {
        await providerApi.deleteProviderKey(getProviderId(), key.id);
        keys = keys.filter((item) => item.id !== key.id);
        if (!keys.length && pageCursors.length > 1) pageCursors = pageCursors.slice(0, -1);
        keyToRemove = null;
        await load();
        onChanged();
      } catch (error) {
        errorMessage = localizedError(error, 'Could not remove this provider key.', tr);
      } finally {
        deletingId = '';
      }
    }
  function syncProvider(): void { const pid = getProviderId(); const token = getRefreshToken(); if (pid && (pid !== loadedProviderId || token !== lastRefreshToken)) { if (pid !== loadedProviderId) pageCursors = [null]; loadedProviderId = pid; lastRefreshToken = token; void load(); } }
  function mount() { syncProvider(); return () => dispose(); }
  function dispose() { generation += 1; }
  return { mount, dispose, syncProvider, load, nextPage, previousPage, toggleKey, reorderKey, remove, confirmRemove, get keys() { return keys; }, set keys(value: typeof keys) { keys = value; }, get keyToRemove() { return keyToRemove; }, set keyToRemove(value: typeof keyToRemove) { keyToRemove = value; }, get nextCursor() { return nextCursor; }, set nextCursor(value: typeof nextCursor) { nextCursor = value; }, get pageCursors() { return pageCursors; }, set pageCursors(value: typeof pageCursors) { pageCursors = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get busyId() { return busyId; }, set busyId(value: typeof busyId) { busyId = value; }, get deletingId() { return deletingId; }, set deletingId(value: typeof deletingId) { deletingId = value; }, KEY_PAGE_SIZE };
}

export type CodexAccountsStore = ReturnType<typeof createCodexAccountsStore>;
