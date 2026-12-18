import { copyText } from '../../lib/clipboard';
import { apiKeyApi, overviewApi } from '../../lib/api';
import { showDashboardToast } from '../../lib/dashboard-ui';
import { formatCount, formatGatewayEndpoint, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { Overview, RequestLog, RequestStatistics } from '../../lib/types';
import {
  comboTraffic,
  modelTraffic,
  providerHealthFromStats,
  RANGES,
  type RangeKey,
} from './overview.data';

export function createOverviewStore(getTr: () => Translate, getLocale: () => Locale, onConnectionChange: (value: 'idle' | 'loading' | 'loaded' | 'error') => void, onProviderCountChange: (count: number) => void, onGatewayAddressChange: (host: unknown, port: unknown) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const locale: Locale = getLocale();
    let overview = $state<Overview | null>(null);
    let stats = $state<RequestStatistics | null>(null);
    let recent = $state<RequestLog[]>([]);
    let proxyCount = $state(0);
    let proxiesEnabled = $state(0);
    let errorMessage = $state('');
    let noticeDismissed = $state(false);
    let quickstartDismissed = $state(false);
    let loading = $state(true);
    let refreshing = $state(false);
    let live = $state(false);
    let range = $state<RangeKey>('24H');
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
    let comboNames = $state<Array<{ id: string; name: string }>>([]);
    let providerRows = $state<Array<{ id: string; name: string | null; enabled: boolean; invalid_api_key_count: number }>>([]);
    const endpoint = $derived.by(() => {
      const raw = formatGatewayEndpoint(host, port);
      return /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
    });
    const apiRange = $derived(RANGES.find((r) => r.key === range)?.apiRange ?? '1d');
    const rangeLabel = $derived(range);
    const rangeSubtitle = $derived(translate('Total requests · {range}', { range: rangeLabel }));
    // No requests yet means no rate at all: a 0 with a red tone would read as
    // total failure on a fresh install. The backend reports 0.0 in that case,
    // so the store maps it to null and the card renders '—'.
    const successRate = $derived(stats && stats.total_requests > 0 ? Math.round(stats.success_rate * 10) / 10 : null);
    const health = $derived(stats ? providerHealthFromStats(providerRows, stats) : null);
    const combosRollup = $derived(stats ? comboTraffic(stats, comboNames) : []);
    const modelsRollup = $derived(stats ? modelTraffic(stats) : []);
    // Latency follows the tail, not a fixed 15s guess: a p95 at or above the
    // last histogram bound (15s) is a floor, so the card warns on the sample
    // count that lacks a real percentile instead of an invented threshold.
    const latencyWarning = $derived(Boolean(stats && (stats.latency.p95_is_floor || stats.latency.open_ended)));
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
      try {
        // One aggregate round trip: counters, statistics, the newest
        // requests page, provider config rows, combo names and settings
        // arrive together, so the page never paints a half-loaded empty
        // state and a refresh costs one request instead of seven plus a
        // quota fan-out.
        const payload = await overviewApi.dashboard(apiRange);
        if (requestGeneration !== generation) return;
        overview = payload.overview;
        stats = payload.statistics;
        recent = payload.recent_requests;
        providerRows = payload.providers;
        comboNames = payload.combo_names;
        proxyCount = payload.overview.proxy_count ?? 0;
        proxiesEnabled = payload.overview.enabled_proxy_count ?? 0;
        keyModelOptions = payload.statistics.models.top.map((m) => m.label).slice(0, 12);
        const settings = payload.settings;
        host = typeof settings.host === 'string' && settings.host.trim() ? settings.host : '127.0.0.1';
        port = typeof settings.port === 'number' ? settings.port : Number(settings.port) || 8686;
        onGatewayAddressChange(settings.host, settings.port);
        onProviderCountChange(payload.overview.provider_count);
        onConnectionChange('loaded'); updatedAt = new Date(); noticeDismissed = false;
      } catch (error) {
        if (requestGeneration !== generation) return;
        errorMessage = error instanceof Error ? error.message : translate('Something went wrong while loading this page.');
        onConnectionChange('error');
      } finally {
        if (requestGeneration === generation) { loading = false; refreshing = false; }
      }
    }
    function changeRange(next: RangeKey): void { range = next; void load(); }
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
  return { mount, dispose, load, changeRange, setLive, createKey, copyKey, splitCompact, get overview() { return overview; }, set overview(value: typeof overview) { overview = value; }, get stats() { return stats; }, set stats(value: typeof stats) { stats = value; }, get recent() { return recent; }, set recent(value: typeof recent) { recent = value; }, get comboNames() { return comboNames; }, set comboNames(value: typeof comboNames) { comboNames = value; }, get providerRows() { return providerRows; }, set providerRows(value: typeof providerRows) { providerRows = value; }, get proxyCount() { return proxyCount; }, set proxyCount(value: typeof proxyCount) { proxyCount = value; }, get proxiesEnabled() { return proxiesEnabled; }, set proxiesEnabled(value: typeof proxiesEnabled) { proxiesEnabled = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get noticeDismissed() { return noticeDismissed; }, set noticeDismissed(value: typeof noticeDismissed) { noticeDismissed = value; }, get quickstartDismissed() { return quickstartDismissed; }, set quickstartDismissed(value: typeof quickstartDismissed) { quickstartDismissed = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get refreshing() { return refreshing; }, set refreshing(value: typeof refreshing) { refreshing = value; }, get live() { return live; }, set live(value: typeof live) { live = value; }, get range() { return range; }, set range(value: typeof range) { range = value; }, get updatedAt() { return updatedAt; }, set updatedAt(value: typeof updatedAt) { updatedAt = value; }, get host() { return host; }, set host(value: typeof host) { host = value; }, get port() { return port; }, set port(value: typeof port) { port = value; }, get keyOpen() { return keyOpen; }, set keyOpen(value: typeof keyOpen) { keyOpen = value; }, get keyName() { return keyName; }, set keyName(value: typeof keyName) { keyName = value; }, get keyModels() { return keyModels; }, set keyModels(value: typeof keyModels) { keyModels = value; }, get keySecret() { return keySecret; }, set keySecret(value: typeof keySecret) { keySecret = value; }, get keyWarning() { return keyWarning; }, set keyWarning(value: typeof keyWarning) { keyWarning = value; }, get keyBusy() { return keyBusy; }, set keyBusy(value: typeof keyBusy) { keyBusy = value; }, get keyModelOptions() { return keyModelOptions; }, set keyModelOptions(value: typeof keyModelOptions) { keyModelOptions = value; }, get endpoint() { return endpoint; }, get apiRange() { return apiRange; }, get rangeSubtitle() { return rangeSubtitle; }, get successRate() { return successRate; }, get health() { return health; }, get combosRollup() { return combosRollup; }, get modelsRollup() { return modelsRollup; }, get latencyWarning() { return latencyWarning; }, get partial() { return partial; }, get noticeMessage() { return noticeMessage; } };
}

export type OverviewStore = ReturnType<typeof createOverviewStore>;
