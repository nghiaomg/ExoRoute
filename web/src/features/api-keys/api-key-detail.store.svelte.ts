import { apiKeyApi, requestApi } from '../../lib/api';
import { usdToMicros } from '../../lib/api/api-keys';
import { copyText } from '../../lib/clipboard';
import { showDashboardToast, submitTopSearch } from '../../lib/dashboard-ui';
import { localizedError } from '../../lib/errors';
import { formatCompactTokenTotal, formatCount, formatPercent, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPageRoute } from '../../lib/navigation';
import type { GatewayApiKey, GatewayApiKeyStatistics } from '../../lib/types';
import type { RequestLog } from '../../lib/types';
import { formatUtcTimestamp } from '../../lib/format-utc';
import { downloadBlobFile } from '../../lib/download';

export type ApiKeyDetailRange = GatewayApiKeyStatistics['range'];
export const DETAIL_RANGES: ApiKeyDetailRange[] = ['1d', '7d', '30d'];
export const DETAIL_RANGE_KEYS: Record<ApiKeyDetailRange, string> = { '1d': '24 hours', '7d': '7 days', '30d': '30 days' };
const CHART_COLORS = ['var(--accent)', 'var(--chart-good)', 'var(--info)', 'var(--mint)', 'var(--accent-strong)', 'var(--db-danger, var(--accent-strong))'];

export interface ApiKeyDetailOptions {
  getApiKey: () => GatewayApiKey | null;
  getKeyId: () => string;
  getLocale: () => Locale;
  onNavigate: (page: DashboardPageRoute) => void;
}

export function createApiKeyDetailStore(getTr: () => Translate, options: ApiKeyDetailOptions) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  let range = $state<ApiKeyDetailRange>('1d');
  let statistics = $state<GatewayApiKeyStatistics | null>(null);
  let recent = $state<RequestLog[]>([]);
  let statsLoading = $state(true);
  let statsError = $state('');
  let generation = 0;
  let controller: AbortController | null = null;
  let copiedId = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let rankingMode = $state<'model' | 'provider'>('model');

  const createdLabel = $derived.by(() => { const k = options.getApiKey(); return k ? formatUtcTimestamp(k.created_at, options.getLocale()) ?? k.created_at : ''; });
  const lastUsedLabel = $derived.by(() => { const k = options.getApiKey(); return k?.last_used_at ? formatUtcTimestamp(k.last_used_at, options.getLocale()) ?? k.last_used_at : tr('Never used'); });
  const scopeLabel = $derived(options.getApiKey()?.scope_restricted ? tr('Restricted models') : tr('Any model'));
  const failureSlice = $derived(statistics ? statistics.failures : 0);
  const outcomeSlices = $derived([
    { id: 'success', label: tr('Successful'), value: statistics?.successes ?? 0, color: 'var(--chart-good)' },
    { id: 'failure', label: tr('Failed'), value: failureSlice, color: 'var(--db-danger, var(--accent-strong))' },
  ]);
  const tokenSlices = $derived([
    { id: 'input', label: tr('Input tokens'), value: statistics?.input_tokens ?? 0, color: 'var(--accent)' },
    { id: 'output', label: tr('Output tokens'), value: statistics?.output_tokens ?? 0, color: 'var(--chart-good)' },
    { id: 'cached', label: tr('Cached tokens'), value: statistics?.cached_tokens ?? 0, color: 'var(--info)' },
  ]);
  const modelSlices = $derived.by(() => {
    if (!statistics) return [];
    const rows = statistics.models.top.map((model, index) => ({ id: model.id, label: model.label, value: model.requests, color: CHART_COLORS[index % CHART_COLORS.length] }));
    if (statistics.models.others > 0) rows.push({ id: 'others', label: tr('Others'), value: statistics.models.others, color: 'var(--muted)' });
    return rows;
  });
  const successRate = $derived(statistics ? formatPercent(statistics.success_rate, options.getLocale()) : '—');
  const totalTokens = $derived(statistics ? statistics.input_tokens + statistics.output_tokens + statistics.cached_tokens : 0);
  const activityCells = $derived.by(() => {
    if (!statistics) return [];
    const points = statistics.series.points;
    const max = Math.max(1, ...points.map((point) => point.requests));
    return points.map((point) => {
      const date = new Date(point.start.replace(' ', 'T') + 'Z');
      return { id: point.start, requests: point.requests, level: point.requests <= 0 ? 0 : Math.max(1, Math.ceil((point.requests / max) * 4)), label: Number.isNaN(date.valueOf()) ? point.start : new Intl.DateTimeFormat(options.getLocale(), { month: 'short', day: 'numeric', hour: '2-digit' }).format(date) };
    });
  });
  const modelRanking = $derived.by(() => {
    if (!statistics) return [];
    const rows = [...statistics.models.top].sort((a, b) => b.requests - a.requests);
    if (statistics.models.others > 0) rows.push({ id: 'others', label: tr('Others'), requests: statistics.models.others, percentage: 0 });
    const max = Math.max(1, ...rows.map((row) => row.requests));
    return rows.slice(0, 8).map((row) => ({ ...row, share: Math.round((row.requests / max) * 100) }));
  });
  const providerRanking = $derived.by(() => {
    if (!statistics) return [];
    const rows = [...statistics.providers.rows].sort((a, b) => b.requests - a.requests);
    const max = Math.max(1, ...rows.map((row) => row.requests));
    return rows.slice(0, 8).map((row) => ({ id: row.provider ?? 'none', label: row.provider ?? tr('No provider'), requests: row.requests, share: Math.round((row.requests / max) * 100) }));
  });
  const rankingRows = $derived(rankingMode === 'model' ? modelRanking : providerRanking);
  const dailyBars = $derived.by(() => {
    if (!statistics) return [];
    const points = statistics.series.points;
    const peak = Math.max(1, ...points.map((point) => point.requests));
    return points.map((point, index) => ({
      id: point.start,
      label: point.start.slice(5, 10),
      requests: point.requests,
      percent: Math.round((point.requests / peak) * 100),
      index,
    }));
  });

  async function load(next: ApiKeyDetailRange): Promise<void> {
    const requestGeneration = ++generation;
    controller?.abort();
    const activeController = new AbortController();
    controller = activeController;
    range = next;
    statsLoading = true;
    statsError = '';
    try {
      const result = await apiKeyApi.apiKeyStatistics(options.getKeyId(), next, activeController.signal);
      if (requestGeneration !== generation || activeController.signal.aborted) return;
      statistics = result;
      try {
        const page = await requestApi.requests({ api_key_id: options.getKeyId() }, activeController.signal);
        if (requestGeneration === generation) recent = page.requests;
      } catch {
        recent = [];
      }
    } catch (cause) {
      if (requestGeneration !== generation || activeController.signal.aborted) return;
      statsError = localizedError(cause, 'Could not load this API key’s usage.', tr);
    } finally {
      if (requestGeneration === generation) statsLoading = false;
    }
  }

  function mount(): () => void { void load('1d'); return () => dispose(); }
  function dispose(): void { generation += 1; controller?.abort(); if (copyTimer) clearTimeout(copyTimer); }

  async function copyId(): Promise<void> {
    const key = options.getApiKey();
    if (!key) return;
    try {
      if (!(await copyText(key.id))) throw new Error('clipboard unavailable');
      copiedId = true;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copiedId = false), 1800);
    } catch {
      showDashboardToast(tr('Copy failed'));
    }
  }

  async function copyPrefix(): Promise<void> {
    const prefix = options.getApiKey()?.id.slice(0, 12) ?? '';
    try {
      if (!(await copyText(prefix))) throw new Error('clipboard unavailable');
      showDashboardToast(tr('Copied'));
    } catch {
      showDashboardToast(tr('Copy failed'));
    }
  }

  async function exportJson(): Promise<void> {
    try {
      const blob = await apiKeyApi.exportApiKey(options.getKeyId(), 'json', '24h');
      downloadBlobFile(`exoroute-api-key-${options.getKeyId()}.json`, blob);
      showDashboardToast(tr('Export'));
    } catch (cause) {
      showDashboardToast(localizedError(cause, 'Export failed.', tr));
    }
  }

  async function saveLimits(input: { name: string; enabled: boolean; budgetUsd: string; expiresAt: string }): Promise<void> {
    const key = options.getApiKey();
    if (!key) return;
    try {
      await apiKeyApi.updateApiKey(key.id, {
        name: input.name.trim(),
        enabled: input.enabled,
        max_cost_micro_usd: input.budgetUsd.trim() ? usdToMicros(input.budgetUsd) : null,
        expires_at: input.expiresAt ? new Date(input.expiresAt).toISOString() : null,
        allowed_provider_ids: key.allowed_provider_ids ?? [],
        allowed_models: key.allowed_models ?? [],
      });
      showDashboardToast(tr('Save'));
    } catch (cause) {
      showDashboardToast(localizedError(cause, 'Update failed', tr));
    }
  }

  function viewRequests(): void {
    const key = options.getApiKey();
    if (!key) return;
    submitTopSearch(key.name);
    options.onNavigate('requests');
  }

  return {
    mount, dispose, load, copyId, copyPrefix, exportJson, saveLimits, viewRequests, get createdLabel() { return createdLabel; }, get lastUsedLabel() { return lastUsedLabel; }, get scopeLabel() { return scopeLabel; }, get recent() { return recent; }, get dailyBars() { return dailyBars; },
    get outcomeSlices() { return outcomeSlices; }, get tokenSlices() { return tokenSlices; }, get modelSlices() { return modelSlices; }, get successRate() { return successRate; }, get totalTokens() { return totalTokens; }, get activityCells() { return activityCells; }, get rankingRows() { return rankingRows; },
    get range() { return range; }, set range(v: typeof range) { range = v; },
    get statistics() { return statistics; }, set statistics(v: typeof statistics) { statistics = v; },
    get statsLoading() { return statsLoading; }, set statsLoading(v: typeof statsLoading) { statsLoading = v; },
    get statsError() { return statsError; }, set statsError(v: typeof statsError) { statsError = v; },
    get copiedId() { return copiedId; }, set copiedId(v: typeof copiedId) { copiedId = v; },
    get rankingMode() { return rankingMode; }, set rankingMode(v: typeof rankingMode) { rankingMode = v; },
  };
}
export type ApiKeyDetailStore = ReturnType<typeof createApiKeyDetailStore>;
