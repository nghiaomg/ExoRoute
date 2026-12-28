import { createMemo } from 'solid-js';
import { createMutable } from 'solid-js/store';
import { copyText } from '../../lib/clipboard';
import { apiKeyApi, comboApi, overviewApi, providerApi, quotaApi, requestApi, settingsApi, statisticsApi } from '../../lib/api';
import { proxyApi } from '../../lib/api/proxies';
import { showDashboardToast } from '../../lib/dashboard-ui';
import { formatCount, formatGatewayEndpoint, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { GatewayCombo, Overview, Provider, ProviderQuotaResult, RequestLog, RequestStatistics } from '../../lib/types';
import { comboTraffic, LATENCY_TARGET_MS, modelTraffic, providerHealth, RANGES, type RangeKey } from './overview.data';

type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';

export function createOverviewStore(
  getTr: () => Translate,
  getLocale: () => Locale,
  onConnectionChange: (value: ConnectionState) => void,
  onProviderCountChange: (count: number) => void,
  onGatewayAddressChange: (host: unknown, port: unknown) => void,
) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const state = createMutable({
    overview: null as Overview | null,
    stats: null as RequestStatistics | null,
    recent: [] as RequestLog[],
    providers: [] as Provider[],
    combos: [] as GatewayCombo[],
    quotas: new Map<string, ProviderQuotaResult>(),
    proxyCount: 0,
    proxiesEnabled: 0,
    errorMessage: '',
    noticeDismissed: false,
    quickstartDismissed: false,
    loading: true,
    refreshing: false,
    live: false,
    range: '24H' as RangeKey,
    custom: null as { start: number; end: number } | null,
    updatedAt: null as Date | null,
    host: '127.0.0.1',
    port: 8686,
    keyOpen: false,
    keyName: '',
    keyModels: 'all',
    keySecret: '',
    keyWarning: '',
    keyBusy: false,
    keyModelOptions: [] as string[],
  });
  let generation = 0;
  let liveTimer: ReturnType<typeof setInterval> | undefined;

  const endpoint = createMemo(() => {
    const raw = formatGatewayEndpoint(state.host, state.port);
    return /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
  });
  const apiRange = createMemo(() => RANGES.find((item) => item.key === state.range)?.apiRange ?? null);
  const rangeLabel = createMemo(() => state.range === 'CUSTOM' ? translate('Custom') : state.range);
  const rangeSubtitle = createMemo(() => translate('Total requests · {range}', { range: rangeLabel() }));
  const successRate = createMemo(() => state.stats ? Math.round(state.stats.success_rate * 10) / 10 : null);
  const health = createMemo(() => state.providers.length ? providerHealth(state.providers, state.quotas) : null);
  const combosRollup = createMemo(() => state.stats ? comboTraffic(state.stats, state.combos) : []);
  const modelsRollup = createMemo(() => state.stats ? modelTraffic(state.stats) : []);
  const latencyWarning = createMemo(() => Boolean(state.stats && state.stats.average_latency_ms > LATENCY_TARGET_MS));
  const partial = createMemo(() => Boolean(state.stats && (!state.stats.complete || !state.stats.aggregation_current || state.stats.history_truncated || state.stats.status_history_incomplete || state.stats.logged_requests < state.stats.total_requests)));
  const noticeMessage = createMemo(() => {
    if (!state.stats) return '';
    if (!state.stats.complete) return translate('{count} telemetry events were dropped. Displayed totals and percentages use the events that were saved.', { count: formatCount(state.stats.dropped_events, getLocale()) });
    if (!state.stats.aggregation_current) return translate('The background worker is expiring older minute buckets. Values can temporarily include older traffic.');
    return translate('Live telemetry is warming up or some events were dropped, so totals may be incomplete.');
  });

  async function load(isRefresh = false): Promise<void> {
    const requestGeneration = ++generation;
    if (isRefresh) state.refreshing = true; else state.loading = true;
    state.errorMessage = '';
    onConnectionChange('loading');
    void Promise.allSettled([
      proxyApi.proxies().then((rows) => {
        if (requestGeneration === generation) {
          state.proxyCount = rows.length;
          state.proxiesEnabled = rows.filter((proxy) => proxy.enabled).length;
        }
      }),
      providerApi.providers().then(async (rows) => {
        if (requestGeneration !== generation) return;
        state.providers = rows;
        const targets = rows.filter((provider) => provider.enabled && provider.capabilities?.local_quota_tracking === true).slice(0, 12);
        const results = await Promise.allSettled(targets.map((provider) => quotaApi.providerQuota(provider.id)));
        if (requestGeneration === generation) {
          const byId = new Map<string, ProviderQuotaResult>();
          results.forEach((result, index) => { if (result.status === 'fulfilled') byId.set(targets[index].id, result.value); });
          state.quotas = byId;
        }
      }),
      comboApi.combos().then((rows) => { if (requestGeneration === generation) state.combos = rows; }),
    ]);
    try {
      const [summary, statistics, page, settings] = await Promise.all([
        overviewApi.overview(),
        apiRange() ? statisticsApi.statistics(apiRange()!) : Promise.resolve(null),
        requestApi.requests(),
        settingsApi.settings(),
      ]);
      if (requestGeneration !== generation) return;
      state.overview = summary;
      state.stats = statistics;
      state.recent = page.requests;
      if (statistics) state.keyModelOptions = statistics.models.top.map((model) => model.label).slice(0, 12);
      state.host = typeof settings.host === 'string' && settings.host.trim() ? settings.host : '127.0.0.1';
      state.port = typeof settings.port === 'number' ? settings.port : Number(settings.port) || 8686;
      onGatewayAddressChange(settings.host, settings.port);
      onProviderCountChange(summary.provider_count);
      onConnectionChange('loaded');
      state.updatedAt = new Date();
      state.noticeDismissed = false;
    } catch (error) {
      if (requestGeneration !== generation) return;
      state.errorMessage = error instanceof Error ? error.message : translate('Something went wrong while loading this page.');
      onConnectionChange('error');
    } finally {
      if (requestGeneration === generation) { state.loading = false; state.refreshing = false; }
    }
  }

  function changeRange(next: RangeKey): void {
    if (state.range === next) return;
    state.range = next;
    state.stats = null;
    void load();
  }

  function applyCustom(start: number, end: number): void { state.custom = { start, end }; }

  function setLive(value: boolean): void {
    state.live = value;
    if (liveTimer) { clearInterval(liveTimer); liveTimer = undefined; }
    if (value) liveTimer = setInterval(() => void load(true), 30_000);
  }

  async function createKey(): Promise<void> {
    const name = state.keyName.trim();
    if (!name || state.keyBusy) return;
    state.keyBusy = true;
    try {
      const scope = state.keyModels !== 'all' ? { allowed_provider_ids: [], allowed_models: [state.keyModels] } : undefined;
      const created = await apiKeyApi.createApiKey(name, scope);
      state.keySecret = created.key;
      state.keyWarning = created.warning || '';
      showDashboardToast(translate('API key "{name}" created', { name }));
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Failed to create API key'));
    } finally {
      state.keyBusy = false;
    }
  }

  async function copyKey(): Promise<void> {
    try {
      if (!(await copyText(state.keySecret))) throw new Error('clipboard unavailable');
      showDashboardToast(translate('Key copied to clipboard'));
    } catch {
      showDashboardToast(translate('Clipboard unavailable'));
    }
  }

  function splitCompact(value: string): [string, string | null] {
    const match = /^(\d*\.?\d+)([KMBT])$/.exec(value);
    return match ? [match[1], match[2]] : [value, null];
  }

  function dispose(): void { generation += 1; if (liveTimer) clearInterval(liveTimer); liveTimer = undefined; }
  function mount() { void load(); return () => dispose(); }

  return {
    mount, dispose, load, changeRange, applyCustom, setLive, createKey, copyKey, splitCompact,
    get custom() { return state.custom; },
    get overview() { return state.overview; },
    get stats() { return state.stats; },
    get recent() { return state.recent; },
    get providers() { return state.providers; },
    get combos() { return state.combos; },
    get quotas() { return state.quotas; },
    get proxyCount() { return state.proxyCount; },
    get proxiesEnabled() { return state.proxiesEnabled; },
    get errorMessage() { return state.errorMessage; },
    get noticeDismissed() { return state.noticeDismissed; }, set noticeDismissed(value: boolean) { state.noticeDismissed = value; },
    get quickstartDismissed() { return state.quickstartDismissed; }, set quickstartDismissed(value: boolean) { state.quickstartDismissed = value; },
    get loading() { return state.loading; }, get refreshing() { return state.refreshing; },
    get live() { return state.live; }, get range() { return state.range; },
    get updatedAt() { return state.updatedAt; }, get host() { return state.host; }, get port() { return state.port; },
    get keyOpen() { return state.keyOpen; }, set keyOpen(value: boolean) { state.keyOpen = value; },
    get keyName() { return state.keyName; }, set keyName(value: string) { state.keyName = value; },
    get keyModels() { return state.keyModels; }, set keyModels(value: string) { state.keyModels = value; },
    get keySecret() { return state.keySecret; }, set keySecret(value: string) { state.keySecret = value; }, get keyWarning() { return state.keyWarning; }, get keyBusy() { return state.keyBusy; },
    get keyModelOptions() { return state.keyModelOptions; },
    get endpoint() { return endpoint(); }, get apiRange() { return apiRange(); }, get rangeLabel() { return rangeLabel(); },
    get rangeSubtitle() { return rangeSubtitle(); }, get successRate() { return successRate(); }, get health() { return health(); },
    get combosRollup() { return combosRollup(); }, get modelsRollup() { return modelsRollup(); },
    get latencyWarning() { return latencyWarning(); }, get partial() { return partial(); }, get noticeMessage() { return noticeMessage(); }, RANGES,
  };
}

export type OverviewStore = ReturnType<typeof createOverviewStore>;
