import { proxyApi } from '../../lib/api/proxies';
import { ApiError } from '../../lib/api/errors';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { GatewayProxy } from '../../lib/types';
import { blankProxy, parseBulkProxyEndpoints } from './proxy.state';

export function createBulkProxyImportStore(getTr: () => Translate, onImported: (created: number) => void) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  let open = $state(false);
  let text = $state('');
  let namePrefix = $state('Proxy pool');
  let busy = $state(false);
  let error = $state('');
  let completed = $state<number | null>(null);
  const parsed = $derived(parseBulkProxyEndpoints(text, tr));

  async function importAll(): Promise<void> {
    if (busy || parsed.errors.length || parsed.endpoints.length === 0) return;
    busy = true;
    error = '';
    completed = null;
    try {
      const proxies: Array<Omit<GatewayProxy, 'id' | 'created_at' | 'updated_at' | 'provider_count'>> = parsed.endpoints.map((endpoint, index) => ({
        ...blankProxy((namePrefix.trim() || tr('Proxy')) + ' ' + String(index + 1).padStart(3, '0')),
        endpoints: [{ ...endpoint, priority: 0 }],
      }));
      const result = await proxyApi.bulkCreateProxies(proxies);
      completed = result.created;
      onImported(result.created);
    } catch (cause) {
      const partial = cause instanceof ApiError ? (cause as ApiError & { created?: number; created_ids?: string[] }) : null;
      if (partial?.created) {
        completed = partial.created;
        onImported(partial.created);
      }
      error = localizedError(cause, 'Bulk proxy import failed.', tr);
    } finally {
      busy = false;
    }
  }

  function close(): void {
    if (busy) return;
    open = false;
    text = '';
    error = '';
    completed = null;
  }

  function openDialog(): void { open = true; }

  return {
    importAll, close, openDialog, get parsed() { return parsed; },
    get open() { return open; }, set open(v: typeof open) { open = v; },
    get text() { return text; }, set text(v: typeof text) { text = v; },
    get namePrefix() { return namePrefix; }, set namePrefix(v: typeof namePrefix) { namePrefix = v; },
    get busy() { return busy; }, set busy(v: typeof busy) { busy = v; },
    get error() { return error; }, set error(v: typeof error) { error = v; },
    get completed() { return completed; }, set completed(v: typeof completed) { completed = v; },
  };
}
export type BulkProxyImportStore = ReturnType<typeof createBulkProxyImportStore>;
