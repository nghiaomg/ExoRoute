import { createMemo } from 'solid-js';
import { createMutable } from 'solid-js/store';
import { ApiError } from '../../lib/api/errors';
import { proxyApi } from '../../lib/api/proxies';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { GatewayProxy } from '../../lib/types';
import { blankProxy, parseBulkProxyEndpoints } from './proxy.state';

export function createBulkProxyImportStore(getTr: () => Translate, onImported: (created: number) => void) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  const state = createMutable({ open: false, text: '', namePrefix: 'Proxy pool', busy: false, error: '', completed: null as number | null });
  const parsed = createMemo(() => parseBulkProxyEndpoints(state.text, tr));

  async function importAll(): Promise<void> {
    const result = parsed();
    if (state.busy || result.errors.length || result.endpoints.length === 0) return;
    state.busy = true;
    state.error = '';
    state.completed = null;
    try {
      const proxies: Array<Omit<GatewayProxy, 'id' | 'created_at' | 'updated_at' | 'provider_count'>> = result.endpoints.map((endpoint, index) => ({
        ...blankProxy(`${state.namePrefix.trim() || tr('Proxy')} ${String(index + 1).padStart(3, '0')}`),
        endpoints: [{ ...endpoint, priority: 0 }],
      }));
      const created = await proxyApi.bulkCreateProxies(proxies);
      state.completed = created.created;
      onImported(created.created);
    } catch (cause) {
      const partial = cause instanceof ApiError ? cause as ApiError & { created?: number; created_ids?: string[] } : null;
      if (partial?.created) {
        state.completed = partial.created;
        onImported(partial.created);
      }
      state.error = localizedError(cause, 'Bulk proxy import failed.', tr);
    } finally {
      state.busy = false;
    }
  }

  function close(): void {
    if (state.busy) return;
    state.open = false;
    state.text = '';
    state.error = '';
    state.completed = null;
  }

  return {
    importAll, close, openDialog: () => { state.open = true; },
    get parsed() { return parsed(); },
    get open() { return state.open; }, set open(value: boolean) { state.open = value; },
    get text() { return state.text; }, set text(value: string) { state.text = value; },
    get namePrefix() { return state.namePrefix; }, set namePrefix(value: string) { state.namePrefix = value; },
    get busy() { return state.busy; }, get error() { return state.error; },
    get completed() { return state.completed; },
  };
}

export type BulkProxyImportStore = ReturnType<typeof createBulkProxyImportStore>;
