import { keyPortalApi, KeyPortalError, type KeyPortalRange, type KeyPortalStats } from '../../lib/api/keyPortal';
import { downloadBlobFile } from '../../lib/download';
import type { Translate } from '../../lib/format';

export const KEY_PORTAL_RANGES: KeyPortalRange[] = ['24h', '7d', '30d'];

export function createKeyPortalStore(getTr: () => Translate) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  let range = $state<KeyPortalRange>('24h');
  let stats = $state<KeyPortalStats | null>(null);
  let loading = $state(false);
  let errorMessage = $state('');

  async function load(): Promise<void> {
    loading = true;
    errorMessage = '';
    try {
      stats = await keyPortalApi.stats(range);
    } catch (error) {
      errorMessage = error instanceof KeyPortalError ? error.message : tr('Could not load key statistics. Try again.');
    } finally {
      loading = false;
    }
  }

  function pickRange(next: KeyPortalRange): void {
    if (next === range) return;
    range = next;
    void load();
  }

  async function exportJson(keyId: string): Promise<void> {
    const selectedRange = range;
    try {
      const blob = await keyPortalApi.export('json', selectedRange);
      downloadBlobFile(`exoroute-${keyId}-${selectedRange}.json`, blob);
    } catch {
      // The portal export endpoint may be unavailable; the page stays usable.
    }
  }

  function mount(): () => void { void load(); return () => {}; }

  return {
    load, pickRange, exportJson, mount,
    get range() { return range; }, set range(v: typeof range) { range = v; },
    get stats() { return stats; }, set stats(v: typeof stats) { stats = v; },
    get loading() { return loading; }, set loading(v: typeof loading) { loading = v; },
    get errorMessage() { return errorMessage; }, set errorMessage(v: typeof errorMessage) { errorMessage = v; },
  };
}
export type KeyPortalStore = ReturnType<typeof createKeyPortalStore>;
