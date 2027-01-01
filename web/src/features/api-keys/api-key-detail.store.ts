import { createMemo, createSignal } from 'solid-js';
import { apiKeyApi, requestApi } from '../../lib/api';
import { usdToMicros } from '../../lib/api/api-keys';
import { copyText } from '../../lib/clipboard';
import { showDashboardToast, submitTopSearch } from '../../lib/dashboard-ui';
import { localizedError } from '../../lib/errors';
import { formatPercent, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPageRoute } from '../../lib/navigation';
import type { GatewayApiKey, GatewayApiKeyStatistics, RequestLog } from '../../lib/types';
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
  const [range, setRange] = createSignal<ApiKeyDetailRange>('1d');
  const [statistics, setStatistics] = createSignal<GatewayApiKeyStatistics | null>(null);
  const [recent, setRecent] = createSignal<RequestLog[]>([]);
  const [statsLoading, setStatsLoading] = createSignal(true);
  const [statsError, setStatsError] = createSignal('');
  const [copiedId, setCopiedId] = createSignal(false);
  const [rankingMode, setRankingMode] = createSignal<'model' | 'provider'>('model');
  let generation = 0;
  let controller: AbortController | null = null;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  const createdLabel = createMemo(() => { const key = options.getApiKey(); return key ? formatUtcTimestamp(key.created_at, options.getLocale()) ?? key.created_at : ''; });
  const lastUsedLabel = createMemo(() => { const key = options.getApiKey(); return key?.last_used_at ? formatUtcTimestamp(key.last_used_at, options.getLocale()) ?? key.last_used_at : tr('Never used'); });
  const scopeLabel = createMemo(() => options.getApiKey()?.scope_restricted ? tr('Restricted models') : tr('Any model'));
  const failureSlice = createMemo(() => statistics()?.failures ?? 0);
  const outcomeSlices = createMemo(() => [
    { id: 'success', label: tr('Successful'), value: statistics()?.successes ?? 0, color: 'var(--chart-good)' },
    { id: 'failure', label: tr('Failed'), value: failureSlice(), color: 'var(--db-danger, var(--accent-strong))' },
  ]);
  const tokenSlices = createMemo(() => [
    { id: 'input', label: tr('Input tokens'), value: statistics()?.input_tokens ?? 0, color: 'var(--accent)' },
    { id: 'output', label: tr('Output tokens'), value: statistics()?.output_tokens ?? 0, color: 'var(--chart-good)' },
    { id: 'cached', label: tr('Cached tokens'), value: statistics()?.cached_tokens ?? 0, color: 'var(--info)' },
  ]);
  const modelSlices = createMemo(() => {
    const current = statistics();
    if (!current) return [];
    const rows = current.models.top.map((model, index) => ({ id: model.id, label: model.label, value: model.requests, color: CHART_COLORS[index % CHART_COLORS.length] }));
    if (current.models.others > 0) rows.push({ id: 'others', label: tr('Others'), value: current.models.others, color: 'var(--muted)' });
    return rows;
  });
  const successRate = createMemo(() => statistics() ? formatPercent(statistics()!.success_rate, options.getLocale()) : '—');
  const totalTokens = createMemo(() => { const current = statistics(); return current ? current.input_tokens + current.output_tokens + current.cached_tokens : 0; });
  const activityCells = createMemo(() => {
    const current = statistics();
    if (!current) return [];
    const points = current.series.points;
    const max = Math.max(1, ...points.map((point) => point.requests));
    return points.map((point) => {
      const date = new Date(point.start.replace(' ', 'T') + 'Z');
      return { id: point.start, requests: point.requests, level: point.requests <= 0 ? 0 : Math.max(1, Math.ceil((point.requests / max) * 4)), label: Number.isNaN(date.valueOf()) ? point.start : new Intl.DateTimeFormat(options.getLocale(), { month: 'short', day: 'numeric', hour: '2-digit' }).format(date) };
    });
  });
  const modelRanking = createMemo(() => {
    const current = statistics();
    if (!current) return [];
    const rows = [...current.models.top].sort((a, b) => b.requests - a.requests);
    if (current.models.others > 0) rows.push({ id: 'others', label: tr('Others'), requests: current.models.others, percentage: 0 });
    const max = Math.max(1, ...rows.map((row) => row.requests));
    return rows.slice(0, 8).map((row) => ({ ...row, share: Math.round((row.requests / max) * 100) }));
  });
  const providerRanking = createMemo(() => {
    const current = statistics();
    if (!current) return [];
    const rows = [...current.providers.rows].sort((a, b) => b.requests - a.requests);
    const max = Math.max(1, ...rows.map((row) => row.requests));
    return rows.slice(0, 8).map((row) => ({ id: row.provider ?? 'none', label: row.provider ?? tr('No provider'), requests: row.requests, share: Math.round((row.requests / max) * 100) }));
  });
  const rankingRows = createMemo(() => rankingMode() === 'model' ? modelRanking() : providerRanking());
  const dailyBars = createMemo(() => {
    const current = statistics();
    if (!current) return [];
    const points = current.series.points;
    const peak = Math.max(1, ...points.map((point) => point.requests));
    return points.map((point, index) => ({ id: point.start, label: point.start.slice(5, 10), requests: point.requests, percent: Math.round((point.requests / peak) * 100), index }));
  });

  async function load(next: ApiKeyDetailRange): Promise<void> {
    const requestGeneration = ++generation;
    controller?.abort();
    const activeController = new AbortController();
    controller = activeController;
    setRange(next);
    setStatsLoading(true);
    setStatsError('');
    try {
      const result = await apiKeyApi.apiKeyStatistics(options.getKeyId(), next, activeController.signal);
      if (requestGeneration !== generation || activeController.signal.aborted) return;
      setStatistics(result);
      try {
        const page = await requestApi.requests({ api_key_id: options.getKeyId() }, activeController.signal);
        if (requestGeneration === generation) setRecent(page.requests);
      } catch {
        if (requestGeneration === generation) setRecent([]);
      }
    } catch (cause) {
      if (requestGeneration !== generation || activeController.signal.aborted) return;
      setStatsError(localizedError(cause, 'Could not load this API key’s usage.', tr));
    } finally {
      if (requestGeneration === generation) setStatsLoading(false);
    }
  }

  function mount(): () => void { void load('1d'); return () => dispose(); }
  function dispose(): void { generation += 1; controller?.abort(); controller = null; if (copyTimer) clearTimeout(copyTimer); }

  async function copyId(): Promise<void> {
    const key = options.getApiKey();
    if (!key) return;
    try {
      if (!(await copyText(key.id))) throw new Error('clipboard unavailable');
      setCopiedId(true);
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => setCopiedId(false), 1800);
    } catch { showDashboardToast(tr('Copy failed')); }
  }

  async function copyPrefix(): Promise<void> {
    const prefix = options.getApiKey()?.id.slice(0, 12) ?? '';
    try { if (!(await copyText(prefix))) throw new Error('clipboard unavailable'); showDashboardToast(tr('Copied')); }
    catch { showDashboardToast(tr('Copy failed')); }
  }

  async function exportJson(): Promise<void> {
    try {
      const blob = await apiKeyApi.exportApiKey(options.getKeyId(), 'json', '24h');
      downloadBlobFile(`exoroute-api-key-${options.getKeyId()}.json`, blob);
      showDashboardToast(tr('Export'));
    } catch (cause) { showDashboardToast(localizedError(cause, 'Export failed.', tr)); }
  }

  async function saveLimits(input: { name: string; enabled: boolean; budgetUsd: string; expiresAt: string }): Promise<void> {
    const key = options.getApiKey();
    if (!key) return;
    try {
      await apiKeyApi.updateApiKey(key.id, {
        name: input.name.trim(), enabled: input.enabled,
        max_cost_micro_usd: input.budgetUsd.trim() ? usdToMicros(input.budgetUsd) : null,
        expires_at: input.expiresAt ? new Date(input.expiresAt).toISOString() : null,
        allowed_provider_ids: key.allowed_provider_ids ?? [], allowed_models: key.allowed_models ?? [],
      });
      showDashboardToast(tr('Save'));
    } catch (cause) { showDashboardToast(localizedError(cause, 'Update failed', tr)); }
  }

  function viewRequests(): void {
    const key = options.getApiKey();
    if (!key) return;
    submitTopSearch(key.name);
    options.onNavigate('requests');
  }

  return {
    mount, dispose, load, copyId, copyPrefix, exportJson, saveLimits, viewRequests,
    get createdLabel() { return createdLabel(); }, get lastUsedLabel() { return lastUsedLabel(); }, get scopeLabel() { return scopeLabel(); },
    get recent() { return recent(); }, get dailyBars() { return dailyBars(); }, get outcomeSlices() { return outcomeSlices(); }, get tokenSlices() { return tokenSlices(); }, get modelSlices() { return modelSlices(); },
    get successRate() { return successRate(); }, get totalTokens() { return totalTokens(); }, get activityCells() { return activityCells(); }, get rankingRows() { return rankingRows(); },
    get range() { return range(); }, set range(value: ApiKeyDetailRange) { setRange(value); },
    get statistics() { return statistics(); }, set statistics(value: GatewayApiKeyStatistics | null) { setStatistics(value); },
    get statsLoading() { return statsLoading(); }, set statsLoading(value: boolean) { setStatsLoading(value); },
    get statsError() { return statsError(); }, set statsError(value: string) { setStatsError(value); },
    get copiedId() { return copiedId(); }, set copiedId(value: boolean) { setCopiedId(value); },
    get rankingMode() { return rankingMode(); }, set rankingMode(value: 'model' | 'provider') { setRankingMode(value); },
  };
}

export type ApiKeyDetailStore = ReturnType<typeof createApiKeyDetailStore>;
