import { keyPortalApi, KeyPortalError, type KeyPortalRange, type KeyPortalStats } from '../../lib/api/keyPortal';
import { downloadTextFile } from '../../lib/download';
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

  async function exportUsage(format: 'csv' | 'json' = 'json'): Promise<void> {
    if (loading) return;
    loading = true; errorMessage = '';
    try {
      const blob = await keyPortalApi.export(format, range);
      const text = await blob.text();
      downloadTextFile(`key-usage.${format}`, text, blob.type || (format === 'json' ? 'application/json' : 'text/plain'));
    } catch (error) {
      errorMessage = error instanceof KeyPortalError ? error.message : tr('Could not export usage.');
    } finally { loading = false; }
  }

  function mount(): () => void { void load(); return () => {}; }

  return {
    load, pickRange, mount, exportUsage,
    get range() { return range; }, set range(v: typeof range) { range = v; },
    get stats() { return stats; }, set stats(v: typeof stats) { stats = v; },
    get loading() { return loading; }, set loading(v: typeof loading) { loading = v; },
    get errorMessage() { return errorMessage; }, set errorMessage(v: typeof errorMessage) { errorMessage = v; },
  };
}
export type KeyPortalStore = ReturnType<typeof createKeyPortalStore>;
