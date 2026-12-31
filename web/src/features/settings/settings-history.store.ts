import { createSignal } from 'solid-js';
import { settingsApi } from '../../lib/api';
import type { Translate } from '../../lib/format';
import type { SettingsAuditEntry } from '../../lib/types';
import { appendSettingsAuditPage } from './settings-history';

export function createSettingsHistoryStore(getTr: () => Translate) {
  const [entries, setEntries] = createSignal<SettingsAuditEntry[]>([]);
  const [nextBefore, setNextBefore] = createSignal<number | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [loadingMore, setLoadingMore] = createSignal(false);
  const [error, setError] = createSignal('');
  let generation = 0;

  async function load(): Promise<void> {
    const current = ++generation;
    setLoading(true);
    setError('');
    try {
      const page = await settingsApi.settingsAudit();
      if (current !== generation) return;
      setEntries(page.entries);
      setNextBefore(page.next_before);
    } catch {
      if (current === generation) setError(getTr()('Could not load change history.'));
    } finally {
      if (current === generation) setLoading(false);
    }
  }

  async function loadMore(): Promise<void> {
    const cursor = nextBefore();
    if (cursor === null || loadingMore()) return;
    const current = generation;
    setLoadingMore(true);
    try {
      const page = await settingsApi.settingsAudit(cursor);
      if (current !== generation) return;
      setEntries(appendSettingsAuditPage(entries(), page));
      setNextBefore(page.next_before);
    } catch {
      if (current === generation) setError(getTr()('Could not load change history.'));
    } finally {
      setLoadingMore(false);
    }
  }

  return { entries, nextBefore, loading, loadingMore, error, load, loadMore };
}
