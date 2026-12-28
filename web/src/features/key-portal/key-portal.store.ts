import { createSignal } from 'solid-js';
import { keyPortalApi, KeyPortalError, type KeyPortalRange, type KeyPortalStats } from '../../lib/api/keyPortal';
import { downloadBlobFile } from '../../lib/download';
import type { Translate } from '../../lib/format';

export const KEY_PORTAL_RANGES: KeyPortalRange[] = ['24h', '7d', '30d'];

export function createKeyPortalStore(getTr: () => Translate) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  const [range, setRange] = createSignal<KeyPortalRange>('24h');
  const [stats, setStats] = createSignal<KeyPortalStats | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal('');

  async function load(): Promise<void> {
    setLoading(true);
    setErrorMessage('');
    try {
      setStats(await keyPortalApi.stats(range()));
    } catch (error) {
      setErrorMessage(error instanceof KeyPortalError ? error.message : tr('Could not load key statistics. Try again.'));
    } finally {
      setLoading(false);
    }
  }

  function pickRange(next: KeyPortalRange): void {
    if (next === range()) return;
    setRange(next);
    void load();
  }

  async function exportJson(keyId: string): Promise<void> {
    const selectedRange = range();
    try {
      const blob = await keyPortalApi.export('json', selectedRange);
      downloadBlobFile(`exoroute-${keyId}-${selectedRange}.json`, blob);
    } catch {
    }
  }

  function mount(): () => void { void load(); return () => {}; }

  return {
    load,
    pickRange,
    exportJson,
    mount,
    get range() { return range(); },
    set range(value: KeyPortalRange) { setRange(value); },
    get stats() { return stats(); },
    set stats(value: KeyPortalStats | null) { setStats(value); },
    get loading() { return loading(); },
    set loading(value: boolean) { setLoading(value); },
    get errorMessage() { return errorMessage(); },
    set errorMessage(value: string) { setErrorMessage(value); },
  };
}

export type KeyPortalStore = ReturnType<typeof createKeyPortalStore>;
