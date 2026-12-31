import { createMutable } from 'solid-js/store';
import { quotaApi } from '../../lib/api';
import type { Translate } from '../../lib/format';
import type { ProviderQuotaOverviewRow } from '../../lib/types';

export function createQuotaOverviewStore(getTr: () => Translate) {
  const state = createMutable({
    rows: [] as ProviderQuotaOverviewRow[],
    nextCursor: null as string | null,
    loading: false,
    errorMessage: '',
  });

  async function fetchPage(cursor: string | undefined): Promise<void> {
    if (state.loading) return;
    state.loading = true;
    state.errorMessage = '';
    try {
      const page = await quotaApi.providerQuotaOverview(cursor);
      state.rows = cursor ? [...state.rows, ...page.providers] : page.providers;
      state.nextCursor = page.next_cursor;
    } catch {
      state.errorMessage = getTr()('Could not load provider quotas.');
    } finally {
      state.loading = false;
    }
  }

  return {
    state,
    load: () => fetchPage(undefined),
    loadMore: () => (state.nextCursor ? fetchPage(state.nextCursor) : Promise.resolve()),
  };
}

export type QuotaOverviewStore = ReturnType<typeof createQuotaOverviewStore>;
