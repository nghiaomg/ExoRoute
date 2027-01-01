import { createMemo } from 'solid-js';
import { createMutable } from 'solid-js/store';
import { copyText } from '../../lib/clipboard';
import { overviewApi, providerApi, settingsApi, statisticsApi } from '../../lib/api';
import { pingGateway as pingGatewayRequest } from '../../lib/api/gateway';
import { localizedError } from '../../lib/errors';
import { showDashboardToast } from '../../lib/dashboard-ui';
import { formatCount, formatGatewayEndpoint, type Translate } from '../../lib/format';
import { pagePaths, type DashboardPage } from '../../lib/navigation';
import type { Locale } from '../../lib/i18n';
import type { Overview, PublicSettings, RequestStatistics } from '../../lib/types';
import { DASHBOARD_VERSION } from '../../lib/version';
import { errorCodes, faqTopics, filterHelpItems } from './helpTopics';
import { buildDiagnosticReport } from './diagnostics';

const protocols = [
  { path: '/v1/chat/completions', method: 'POST', label: 'Chat Completions', auth: 'Authorization: Bearer <KEY>' },
  { path: '/v1/responses', method: 'POST', label: 'Responses', auth: 'Authorization: Bearer <KEY>' },
  { path: '/v1/messages', method: 'POST', label: 'Anthropic Messages', auth: 'x-api-key: <KEY>\nanthropic-version: 2023-06-01' },
  { path: '/v1/models', method: 'GET', label: 'Models', auth: 'Authorization: Bearer <KEY>' },
];

const pageLabels: Partial<Record<DashboardPage, string>> = {
  overview: 'Overview', providers: 'Providers', combos: 'Combos', proxies: 'Proxies', quota: 'Quota',
  requests: 'Requests', 'api-keys': 'API keys', settings: 'Settings', chat: 'Chat', help: 'Help Center',
};

export function createHelpStore(getTr: () => Translate, getLocale: () => Locale) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const state = createMutable({
    overview: null as Overview | null,
    stats: null as RequestStatistics | null,
    settings: {} as PublicSettings,
    gatewayStatus: 'loading' as 'loading' | 'running' | 'unavailable',
    query: '',
    endpointCopied: false,
    previewOpen: false,
    selectedProtocol: null as string | null,
    pingMs: null as number | null,
    pinging: false,
    health: null as { keyless: number; apiKeys: number } | null,
    loadError: '',
  });
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let pingAbort: AbortController | null = null;
  let active = true;

  const topics = createMemo(() => faqTopics(translate));
  const codes = createMemo(() => errorCodes(translate));
  const endpoint = createMemo(() => formatGatewayEndpoint(
    state.settings.host,
    state.settings.port,
    typeof window !== 'undefined' ? window.location.origin : null,
  ));
  const endpointBase = createMemo(() => endpoint().endsWith('/v1') ? endpoint().slice(0, -3) : endpoint());
  const endpointUrl = createMemo(() => `${endpointBase()}/v1`);
  const visibleTopics = createMemo(() => filterHelpItems(topics(), state.query, (topic) => `${topic.title} ${topic.body} ${topic.keywords}`));
  const visibleCodes = createMemo(() => filterHelpItems(codes(), state.query, (code) => `${code.status} ${code.reason} ${code.detail} ${code.keywords}`));
  const matchCount = createMemo(() => visibleTopics().length + visibleCodes().length);
  const successRate = createMemo(() => state.stats ? `${state.stats.success_rate.toFixed(1)}%` : '—');
  const latencyValue = createMemo(() => state.stats ? Math.round(state.stats.average_latency_ms) : null);
  const latency = createMemo(() => latencyValue() == null ? '—' : `${formatCount(latencyValue()!, getLocale())} ms`);
  const latencyWarn = createMemo(() => latencyValue() != null && latencyValue()! > 15000);
  const retention = createMemo(() => typeof state.settings.request_log_retention_days === 'number' ? state.settings.request_log_retention_days : null);
  const maxRows = createMemo(() => typeof state.settings.request_log_max_rows === 'number' ? state.settings.request_log_max_rows : null);
  const report = createMemo(() => buildDiagnosticReport({
    overview: state.overview,
    stats: state.stats,
    settings: state.settings,
    endpoint: endpointUrl(),
    gatewayStatus: state.gatewayStatus,
    retention: retention(),
    maxRows: maxRows(),
  }, translate));
  const selectedProtocolInfo = createMemo(() => protocols.find((protocol) => protocol.path === state.selectedProtocol) ?? null);
  const guides = createMemo(() => [
    { title: translate('Connect a provider'), hint: translate('Add an upstream and at least one API key.'), icon: 'i-link', page: 'providers' as DashboardPage },
    { title: translate('Create a combo'), hint: translate('Group models behind one name with failover.'), icon: 'i-layers', page: 'combos' as DashboardPage },
    { title: translate('View requests'), hint: translate('Inspect outcomes, latency, and upstream errors.'), icon: 'i-clipboard', page: 'requests' as DashboardPage },
    { title: translate('Try in Chat'), hint: translate('Send a prompt through the gateway from the dashboard.'), icon: 'i-terminal', page: 'chat' as DashboardPage },
  ]);
  const docsLinks = createMemo(() => [
    { title: translate('Quickstart'), hint: translate('First request in five minutes'), icon: 'i-play', href: pagePaths['docs-quickstart'] },
    { title: translate('API reference'), hint: translate('Every endpoint and header'), icon: 'i-key', href: pagePaths['docs-reference'] },
    { title: translate('Integrations'), hint: translate('Clients and SDK setup'), icon: 'i-zap', href: pagePaths['docs-integrations'] },
  ]);

  function loadHelp(): void {
    const overviewLoad = overviewApi.overview()
      .then((value) => {
        if (active) {
          state.overview = value;
          state.gatewayStatus = 'running';
        }
        return value;
      })
      .catch(() => {
        if (active) state.gatewayStatus = 'unavailable';
        return null;
      });
    void statisticsApi.statistics('1d').then((value) => { if (active) state.stats = value; })
      .catch((error) => { if (active) state.loadError = localizedError(error, 'Could not load help data.', translate); });
    void settingsApi.settings().then((value) => { if (active) state.settings = value; })
      .catch((error) => { if (active) state.loadError = localizedError(error, 'Could not load help data.', translate); });
    void Promise.all([providerApi.providers().catch(() => []), overviewLoad]).then(([providers, overview]) => {
      if (!active) return;
      state.health = {
        keyless: providers.filter((provider) => provider.enabled && !(provider.api_key_count ?? 0)).length,
        apiKeys: typeof overview?.enabled_api_key_count === 'number' ? overview.enabled_api_key_count : (overview?.api_key_count ?? 0),
      };
    }).catch((error) => { if (active) state.loadError = localizedError(error, 'Could not load help data.', translate); });
  }

  function dispose(): void {
    active = false;
    pingAbort?.abort();
    pingAbort = null;
    clearTimeout(copyTimer);
  }

  function targetLabel(page: DashboardPage): string { return pageLabels[page] ?? page; }

  async function copyValue(value: string, message: string): Promise<void> {
    try {
      if (!(await copyText(value))) throw new Error('clipboard unavailable');
      showDashboardToast(message);
    } catch {
      showDashboardToast(translate('Copy failed'));
    }
  }

  async function copyEndpoint(): Promise<void> {
    try {
      if (!(await copyText(endpointUrl()))) throw new Error('clipboard unavailable');
      state.endpointCopied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { state.endpointCopied = false; }, 1600);
    } catch {
      showDashboardToast(translate('Copy failed'));
    }
  }

  function scrollToSection(id: string): void {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function pingGateway(): Promise<void> {
    pingAbort?.abort();
    const controller = new AbortController();
    pingAbort = controller;
    state.pinging = true;
    state.pingMs = null;
    try {
      state.pingMs = await pingGatewayRequest(endpointBase(), { signal: controller.signal, timeoutMs: 8000 });
    } catch (error) {
      if (controller.signal.aborted || !active) return;
      state.pingMs = -1;
      showDashboardToast(localizedError(error, 'Could not reach the ExoRoute API. Check that the gateway is running and try again.', translate));
    } finally {
      if (pingAbort === controller) { pingAbort = null; state.pinging = false; }
    }
  }

  function statusTone(status: number): string {
    if (status >= 500) return 'critical';
    if (status === 429) return 'warn';
    return 'client';
  }

  return {
    mount: () => { loadHelp(); return dispose; },
    dispose,
    loadHelp,
    copyValue,
    copyEndpoint,
    scrollToSection,
    copyDiagnostics: () => { state.previewOpen = true; },
    pingGateway,
    statusTone,
    get overview() { return state.overview; },
    get stats() { return state.stats; },
    get settings() { return state.settings; },
    get gatewayStatus() { return state.gatewayStatus; },
    get query() { return state.query; },
    set query(value: string) { state.query = value; },
    get endpointCopied() { return state.endpointCopied; },
    get previewOpen() { return state.previewOpen; },
    set previewOpen(value: boolean) { state.previewOpen = value; },
    get selectedProtocol() { return state.selectedProtocol; },
    set selectedProtocol(value: string | null) { state.selectedProtocol = value; },
    get pingMs() { return state.pingMs; },
    get pinging() { return state.pinging; },
    get health() { return state.health; },
    get loadError() { return state.loadError; },
    pageLabels,
    targetLabel,
    get topics() { return topics(); },
    get codes() { return codes(); },
    get endpoint() { return endpoint(); },
    get endpointBase() { return endpointBase(); },
    get endpointUrl() { return endpointUrl(); },
    get visibleTopics() { return visibleTopics(); },
    get visibleCodes() { return visibleCodes(); },
    get matchCount() { return matchCount(); },
    get successRate() { return successRate(); },
    get latency() { return latency(); },
    get latencyWarn() { return latencyWarn(); },
    get retention() { return retention(); },
    get maxRows() { return maxRows(); },
    get report() { return report(); },
    protocols,
    get selectedProtocolInfo() { return selectedProtocolInfo(); },
    get guides() { return guides(); },
    get docsLinks() { return docsLinks(); },
    DASHBOARD_VERSION,
  };
}

export type HelpStore = ReturnType<typeof createHelpStore>;
