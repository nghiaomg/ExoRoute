import { copyText } from '../../lib/clipboard';
import { apiKeyApi, comboApi, overviewApi, providerApi, quotaApi, requestApi, settingsApi, statisticsApi } from '../../lib/api';
import { proxyApi } from '../../lib/api/proxies';
import { showDashboardToast } from '../../lib/dashboard-ui';
import { formatCount, formatGatewayEndpoint, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { GatewayCombo, Overview, Provider, ProviderQuotaResult, RequestLog, RequestStatistics } from '../../lib/types';
import { comboTraffic, LATENCY_TARGET_MS, modelTraffic, providerHealth, RANGES, type RangeKey } from './overview.data';

export function createOverviewStore(getTr: () => Translate, getLocale: () => Locale, onConnectionChange: (value: 'idle' | 'loading' | 'loaded' | 'error') => void, onProviderCountChange: (count: number) => void, onGatewayAddressChange: (host: unknown, port: unknown) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const locale: Locale = getLocale();
    let overview = $state<Overview | null>(null);
    let stats = $state<RequestStatistics | null>(null);
    let recent = $state<RequestLog[]>([]);
    let providers = $state<Provider[]>([]);
    let combos = $state<GatewayCombo[]>([]);
    let quotas = $state<Map<string, ProviderQuotaResult>>(new Map());
    let proxyCount = $state(0);
    let proxiesEnabled = $state(0);
    let errorMessage = $state('');
    let noticeDismissed = $state(false);
    let quickstartDismissed = $state(false);
    let loading = $state(true);
    let refreshing = $state(false);
    let live = $state(false);
    let range = $state<RangeKey>('24H');
    let custom = $state<{ start: number; end: number } | null>(null);
    let updatedAt = $state<Date | null>(null);
    let host = $state<string>('127.0.0.1');
    let port = $state<number>(8686);
    let generation = 0;
    let liveTimer: ReturnType<typeof setInterval> | undefined;
    let keyOpen = $state(false);
    let keyName = $state('');
    let keyModels = $state('all');
    let keySecret = $state('');
    let keyWarning = $state('');
    let keyBusy = $state(false);
    let keyModelOptions = $state<string[]>([]);
    const endpoint = $derived.by(() => {
      const raw = formatGatewayEndpoint(host, port);
      return /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
    });
    const apiRange = $derived(RANGES.find((r) => r.key === range)?.apiRange ?? null);
    const rangeLabel = $derived(range === 'CUSTOM' ? translate('Custom') : range);
    const rangeSubtitle = $derived(translate('Total requests · {range}', { range: rangeLabel }));
    const successRate = $derived(stats ? Math.round(stats.success_rate * 10) / 10 : null);
    const health = $derived(providers.length ? providerHealth(providers, quotas) : null);
    const combosRollup = $derived(stats ? comboTraffic(stats, combos) : []);
    const modelsRollup = $derived(stats ? modelTraffic(stats) : []);
    const latencyWarning = $derived(Boolean(stats && stats.average_latency_ms > LATENCY_TARGET_MS));
    const partial = $derived(Boolean(stats && (!stats.complete || !stats.aggregation_current || stats.history_truncated || stats.status_history_incomplete || stats.logged_requests < stats.total_requests)));
    const noticeMessage = $derived.by(() => {
      if (!stats) return '';
      if (!stats.complete) return translate('{count} telemetry events were dropped. Displayed totals and percentages use the events that were saved.', { count: formatCount(stats.dropped_events, locale) });
      if (!stats.aggregation_current) return translate('The background worker is expiring older minute buckets. Values can temporarily include older traffic.');
      return translate('Live telemetry is warming up or some events were dropped, so totals may be incomplete.');
    });
    function splitCompact(value: string): [string, string | null] {
      const m = /^(\d*\.?\d+)([KMBT])$/.exec(value);
      return m ? [m[1], m[2]] : [value, null];
    }
    async function load(isRefresh = false): Promise<void> {
      const requestGeneration = ++generation;
      if (isRefresh) refreshing = true; else loading = true;
      errorMessage = '';
      onConnectionChange('loading');
      void Promise.allSettled([
        proxyApi.proxies().then((rows) => { if (requestGeneration === generation) { proxyCount = rows.length; proxiesEnabled = rows.filter((p) => p.enabled).length; } }),
        providerApi.providers().then(async (rows) => {
          if (requestGeneration !== generation) return;
          providers = rows;
          const quotaTargets = rows.filter((p) => p.enabled && p.capabilities?.local_quota_tracking === true).slice(0, 12);
          const results = await Promise.allSettled(quotaTargets.map((p) => quotaApi.providerQuota(p.id)));
          if (requestGeneration === generation) {

            const byId = new Map<string, ProviderQuotaResult>();
            results.forEach((result, index) => {
              if (result.status === 'fulfilled') byId.set(quotaTargets[index].id, result.value);
            });
            quotas = byId;
          }
        }),
        comboApi.combos().then((rows) => { if (requestGeneration === generation) combos = rows; }),
      ]);
      try {
        const [summary, statistics, page, settings] = await Promise.all([overviewApi.overview(), apiRange ? statisticsApi.statistics(apiRange) : Promise.resolve(null), requestApi.requests(), settingsApi.settings()]);
        if (requestGeneration !== generation) return;
        overview = summary; stats = statistics; recent = page.requests;
        if (statistics) keyModelOptions = statistics.models.top.map((m) => m.label).slice(0, 12);
        host = typeof settings.host === 'string' && settings.host.trim() ? settings.host : '127.0.0.1';
        port = typeof settings.port === 'number' ? settings.port : Number(settings.port) || 8686;
        onGatewayAddressChange(settings.host, settings.port);
        onProviderCountChange(summary.provider_count);
        onConnectionChange('loaded'); updatedAt = new Date(); noticeDismissed = false;
      } catch (error) {
        if (requestGeneration !== generation) return;
        errorMessage = error instanceof Error ? error.message : translate('Something went wrong while loading this page.');
        onConnectionChange('error');
      } finally {
        if (requestGeneration === generation) { loading = false; refreshing = false; }
      }
    }
    function changeRange(next: RangeKey): void {
      if (range === next) return;
      range = next;
      stats = null;
      void load();
    }
    function applyCustom(start: number, end: number): void {
      custom = { start, end };
    }
    function setLive(value: boolean): void {
      live = value;
      if (liveTimer) { clearInterval(liveTimer); liveTimer = undefined; }
      if (live) liveTimer = setInterval(() => void load(true), 30000);
    }
    async function createKey(): Promise<void> {
      const name = keyName.trim(); if (!name || keyBusy) return; keyBusy = true;
      try {
        const scope = keyModels !== 'all' ? { allowed_provider_ids: [], allowed_models: [keyModels] } : undefined;
        const created = await apiKeyApi.createApiKey(name, scope);
        keySecret = created.key; keyWarning = created.warning || '';
        showDashboardToast(translate('API key "{name}" created', { name }));
      } catch (error) { showDashboardToast(error instanceof Error ? error.message : translate('Failed to create API key')); }
      finally { keyBusy = false; }
    }
    async function copyKey(): Promise<void> {
      try { if (!(await copyText(keySecret))) throw new Error('clipboard unavailable'); showDashboardToast(translate('Key copied to clipboard')); }
      catch { showDashboardToast(translate('Clipboard unavailable')); }
    }
  function mount() { void load(); return () => dispose(); }
  function dispose() { generation += 1; if (liveTimer) clearInterval(liveTimer); }
  return { mount, dispose, load, changeRange, applyCustom, get custom() { return custom; }, setLive, createKey, copyKey, splitCompact, get overview() { return overview; }, set overview(value: typeof overview) { overview = value; }, get stats() { return stats; }, set stats(value: typeof stats) { stats = value; }, get recent() { return recent; }, set recent(value: typeof recent) { recent = value; }, get providers() { return providers; }, set providers(value: typeof providers) { providers = value; }, get combos() { return combos; }, set combos(value: typeof combos) { combos = value; }, get quotas() { return quotas; }, set quotas(value: typeof quotas) { quotas = value; }, get proxyCount() { return proxyCount; }, set proxyCount(value: typeof proxyCount) { proxyCount = value; }, get proxiesEnabled() { return proxiesEnabled; }, set proxiesEnabled(value: typeof proxiesEnabled) { proxiesEnabled = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get noticeDismissed() { return noticeDismissed; }, set noticeDismissed(value: typeof noticeDismissed) { noticeDismissed = value; }, get quickstartDismissed() { return quickstartDismissed; }, set quickstartDismissed(value: typeof quickstartDismissed) { quickstartDismissed = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get refreshing() { return refreshing; }, set refreshing(value: typeof refreshing) { refreshing = value; }, get live() { return live; }, set live(value: typeof live) { live = value; }, get range() { return range; }, set range(value: typeof range) { range = value; }, get updatedAt() { return updatedAt; }, set updatedAt(value: typeof updatedAt) { updatedAt = value; }, get host() { return host; }, set host(value: typeof host) { host = value; }, get port() { return port; }, set port(value: typeof port) { port = value; }, get keyOpen() { return keyOpen; }, set keyOpen(value: typeof keyOpen) { keyOpen = value; }, get keyName() { return keyName; }, set keyName(value: typeof keyName) { keyName = value; }, get keyModels() { return keyModels; }, set keyModels(value: typeof keyModels) { keyModels = value; }, get keySecret() { return keySecret; }, set keySecret(value: typeof keySecret) { keySecret = value; }, get keyWarning() { return keyWarning; }, set keyWarning(value: typeof keyWarning) { keyWarning = value; }, get keyBusy() { return keyBusy; }, set keyBusy(value: typeof keyBusy) { keyBusy = value; }, get keyModelOptions() { return keyModelOptions; }, set keyModelOptions(value: typeof keyModelOptions) { keyModelOptions = value; }, get endpoint() { return endpoint; }, get apiRange() { return apiRange; }, get rangeLabel() { return rangeLabel; }, get rangeSubtitle() { return rangeSubtitle; }, get successRate() { return successRate; }, get health() { return health; }, get combosRollup() { return combosRollup; }, get modelsRollup() { return modelsRollup; }, get latencyWarning() { return latencyWarning; }, get partial() { return partial; }, get noticeMessage() { return noticeMessage; }, RANGES };
}

export type OverviewStore = ReturnType<typeof createOverviewStore>;
