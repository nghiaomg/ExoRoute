import { apiKeyApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { GatewayApiKeyStatistics } from '../../lib/types';

export type UsageRange = GatewayApiKeyStatistics['range'];
export const USAGE_RANGES: UsageRange[] = ['1d', '7d', '30d'];
export const USAGE_RANGE_KEYS: Record<UsageRange, string> = { '1d': '24 hours', '7d': '7 days', '30d': '30 days' };

export function createApiKeyUsageStore(getTr: () => Translate, getApiKeyId: () => string) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  let range = $state<UsageRange>('1d');
  let statistics = $state<GatewayApiKeyStatistics | null>(null);
  let loading = $state(true);
  let errorMessage = $state('');
  let generation = 0;
  let controller: AbortController | null = null;

  const modelRows = $derived.by(() => {
    if (!statistics) return [];
    const rows = statistics.models.top.map((model) => ({ id: model.id, label: model.label, requests: model.requests, share: model.percentage }));
    if (statistics.models.others > 0) {
      const total = statistics.total_requests;
      rows.push({ id: 'others', label: tr('Others'), requests: statistics.models.others, share: total > 0 ? (statistics.models.others / total) * 100 : 0 });
    }
    return rows;
  });
  const maxModelRequests = $derived(Math.max(0, ...modelRows.map((row) => row.requests)));

  async function load(next: UsageRange): Promise<void> {
    const requestGeneration = ++generation;
    controller?.abort();
    const activeController = new AbortController();
    controller = activeController;
    range = next;
    loading = true;
    errorMessage = '';
    try {
      const result = await apiKeyApi.apiKeyStatistics(getApiKeyId(), next, activeController.signal);
      if (requestGeneration !== generation || activeController.signal.aborted) return;
      statistics = result;
    } catch (cause) {
      if (requestGeneration !== generation || activeController.signal.aborted) return;
      errorMessage = localizedError(cause, 'Could not load this API key’s usage.', tr);
    } finally {
      if (requestGeneration === generation) loading = false;
    }
  }

  function mount(): () => void { void load('1d'); return () => dispose(); }
  function dispose(): void { generation += 1; controller?.abort(); controller = null; }

  return {
    load, mount, dispose, get modelRows() { return modelRows; }, get maxModelRequests() { return maxModelRequests; },
    get range() { return range; }, set range(v: typeof range) { range = v; },
    get statistics() { return statistics; }, set statistics(v: typeof statistics) { statistics = v; },
    get loading() { return loading; }, set loading(v: typeof loading) { loading = v; },
    get errorMessage() { return errorMessage; }, set errorMessage(v: typeof errorMessage) { errorMessage = v; },
  };
}
export type ApiKeyUsageStore = ReturnType<typeof createApiKeyUsageStore>;
