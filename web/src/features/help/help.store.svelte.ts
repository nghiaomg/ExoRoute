import { copyText } from '../../lib/clipboard';
import { overviewApi, providerApi, settingsApi, statisticsApi } from '../../lib/api';
import { pingGateway as pingGatewayRequest } from '../../lib/api/gateway';
import { localizedError } from '../../lib/errors';
import { showDashboardToast } from '../../lib/dashboard-ui';
import { formatCount, formatUptime, formatGatewayEndpoint, type Translate } from '../../lib/format';
import type { DashboardPage } from '../../lib/navigation';
import type { Locale } from '../../lib/i18n';
import type { Overview, PublicSettings, RequestStatistics } from '../../lib/types';
import { DASHBOARD_VERSION } from '../../lib/version';
import { errorCodes, faqTopics, filterHelpItems } from './helpTopics';
import { buildDiagnosticReport } from './diagnostics';

export function createHelpStore(getTr: () => Translate, getLocale: () => Locale) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const locale: Locale = getLocale();
  const locationOrigin = typeof window !== 'undefined' ? window.location.origin : null;
    let overview = $state<Overview | null>(null);
    let stats = $state<RequestStatistics | null>(null);
    let settings = $state<PublicSettings>({});
    let gatewayStatus = $state<'loading' | 'running' | 'unavailable'>('loading');
    let query = $state('');
    let endpointCopied = $state(false);
    let copyTimer: ReturnType<typeof setTimeout> | undefined;
    let previewOpen = $state(false);
    let selectedProtocol = $state<string | null>(null);
    let pingMs = $state<number | null>(null);
    let pinging = $state(false);
    let pingAbort: AbortController | null = null;
    let active = true;
    let health = $state<{ keyless: number; apiKeys: number } | null>(null);
    let loadError = $state('');

      function loadHelp(): void {
      const overviewLoad = overviewApi.overview()
        .then((value) => {
          overview = value;
          gatewayStatus = 'running';
          return value;
        })
        .catch(() => {
          gatewayStatus = 'unavailable';
          return null;
        });
      void statisticsApi.statistics('1d').then((value) => (stats = value)).catch((error) => { loadError = localizedError(error, 'Could not load help data.', translate); });
      void settingsApi.settings().then((value) => (settings = value)).catch((error) => { loadError = localizedError(error, 'Could not load help data.', translate); });
      void Promise.all([providerApi.providers().catch(() => []), overviewLoad]).then(([provs, ov]) => {
        health = {
          keyless: provs.filter((p) => p.enabled && !(p.api_key_count ?? 0)).length,
          apiKeys: typeof ov?.enabled_api_key_count === 'number' ? ov.enabled_api_key_count : (ov?.api_key_count ?? 0),
        };
      }).catch((error) => { loadError = localizedError(error, 'Could not load help data.', translate); });
    }
    function dispose() { active = false; pingAbort?.abort(); pingAbort = null; clearTimeout(copyTimer); }

    const pageLabels: Partial<Record<DashboardPage, string>> = {
      overview: 'Overview',
      providers: 'Providers',
      combos: 'Combos',
      proxies: 'Proxies',
      quota: 'Quota',
      requests: 'Requests',
      'api-keys': 'API keys',
      settings: 'Settings',
      chat: 'Chat',
      help: 'Help Center',
    };

    function targetLabel(page: DashboardPage): string {
      return pageLabels[page] ?? page;
    }

    const topics = $derived(faqTopics(translate));
    const codes = $derived(errorCodes(translate));
    const endpoint = $derived(
      formatGatewayEndpoint(
        settings.host,
        settings.port,
        typeof window !== 'undefined' ? locationOrigin : null,
      ),
    );
    const endpointBase = $derived(endpoint.endsWith('/v1') ? endpoint.slice(0, -3) : endpoint);
    const endpointUrl = $derived(`${endpointBase}/v1`);
    const visibleTopics = $derived(
      filterHelpItems(topics, query, (topic) => `${topic.title} ${topic.body} ${topic.keywords}`),
    );
    const visibleCodes = $derived(
      filterHelpItems(codes, query, (code) => `${code.status} ${code.reason} ${code.detail} ${code.keywords}`),
    );
    const matchCount = $derived(visibleTopics.length + visibleCodes.length);

    const successRate = $derived(stats ? `${stats.success_rate.toFixed(1)}%` : '—');
    const latencyValue = $derived(stats ? Math.round(stats.average_latency_ms) : null);
    const latency = $derived(latencyValue == null ? '—' : `${formatCount(latencyValue, locale)} ms`);
    const latencyWarn = $derived(latencyValue != null && latencyValue > 15000);
    const retention = $derived(typeof settings.request_log_retention_days === 'number' ? settings.request_log_retention_days : null);
    const maxRows = $derived(typeof settings.request_log_max_rows === 'number' ? settings.request_log_max_rows : null);
    const report = $derived(buildDiagnosticReport({ overview: overview, stats: stats, settings: settings, endpoint: endpointUrl, gatewayStatus: gatewayStatus, retention: retention, maxRows: maxRows }, translate));
    const protocols = [
      { path: '/v1/chat/completions', method: 'POST', label: 'Chat Completions', auth: 'Authorization: Bearer <KEY>' },
      { path: '/v1/responses', method: 'POST', label: 'Responses', auth: 'Authorization: Bearer <KEY>' },
      { path: '/v1/messages', method: 'POST', label: 'Anthropic Messages', auth: 'x-api-key: <KEY>\nanthropic-version: 2023-06-01' },
      { path: '/v1/models', method: 'GET', label: 'Models', auth: 'Authorization: Bearer <KEY>' },
    ];
    const selectedProtocolInfo = $derived(protocols.find((p) => p.path === selectedProtocol) ?? null);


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
        if (!(await copyText(endpointUrl))) throw new Error('clipboard unavailable');
        endpointCopied = true;
        clearTimeout(copyTimer);
        copyTimer = setTimeout(() => (endpointCopied = false), 1600);
      } catch {
        showDashboardToast(translate('Copy failed'));
      }
    }

    function scrollToSection(id: string): void {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function copyDiagnostics(): void { previewOpen = true; }

    async function pingGateway(): Promise<void> {
      pingAbort?.abort();
      const controller = new AbortController();
      pingAbort = controller;
      pinging = true; pingMs = null;
      try {
        pingMs = await pingGatewayRequest(endpointBase, { signal: controller.signal, timeoutMs: 8000 });
      } catch (error) {
        if (controller.signal.aborted || !active) return;
        pingMs = -1;
        showDashboardToast(localizedError(error, 'Could not reach the ExoRoute API. Check that the gateway is running and try again.', translate));
      } finally {
        if (pingAbort === controller) { pingAbort = null; pinging = false; }
      }
    }

    const guides = $derived<Array<{ title: string; hint: string; icon: string; page: DashboardPage }>>([
      { title: translate('Connect a provider'), hint: translate('Add an upstream and at least one API key.'), icon: 'i-link', page: 'providers' },
      { title: translate('Create a combo'), hint: translate('Group models behind one name with failover.'), icon: 'i-layers', page: 'combos' },
      { title: translate('View requests'), hint: translate('Inspect outcomes, latency, and upstream errors.'), icon: 'i-clipboard', page: 'requests' },
      { title: translate('Try in Chat'), hint: translate('Send a prompt through the gateway from the dashboard.'), icon: 'i-terminal', page: 'chat' },

    ]);

    const docsLinks = $derived<Array<{ title: string; hint: string; icon: string; href: string }>>([
      { title: translate('Quickstart'), hint: translate('First request in five minutes'), icon: 'i-play', href: '/docs/quickstart' },
      { title: translate('API reference'), hint: translate('Every endpoint and header'), icon: 'i-key', href: '/docs/reference' },
      { title: translate('Integrations'), hint: translate('Clients and SDK setup'), icon: 'i-zap', href: '/docs/integrations' },
    ]);

    function statusTone(status: number): string {
      if (status >= 500) return 'critical';
      if (status === 429) return 'warn';
      return 'client';
    }

  function mount() { loadHelp(); return () => dispose(); }
  return { mount, dispose, loadHelp, copyValue, copyEndpoint, scrollToSection, copyDiagnostics, pingGateway, statusTone, get overview() { return overview; }, set overview(value: typeof overview) { overview = value; }, get stats() { return stats; }, set stats(value: typeof stats) { stats = value; }, get settings() { return settings; }, set settings(value: typeof settings) { settings = value; }, get gatewayStatus() { return gatewayStatus; }, set gatewayStatus(value: typeof gatewayStatus) { gatewayStatus = value; }, get query() { return query; }, set query(value: typeof query) { query = value; }, get endpointCopied() { return endpointCopied; }, set endpointCopied(value: typeof endpointCopied) { endpointCopied = value; }, get previewOpen() { return previewOpen; }, set previewOpen(value: typeof previewOpen) { previewOpen = value; }, get selectedProtocol() { return selectedProtocol; }, set selectedProtocol(value: typeof selectedProtocol) { selectedProtocol = value; }, get pingMs() { return pingMs; }, set pingMs(value: typeof pingMs) { pingMs = value; }, get pinging() { return pinging; }, set pinging(value: typeof pinging) { pinging = value; }, get health() { return health; }, set health(value: typeof health) { health = value; }, get loadError() { return loadError; }, set loadError(value: typeof loadError) { loadError = value; }, pageLabels, targetLabel, get topics() { return topics; }, get codes() { return codes; }, get endpoint() { return endpoint; }, get endpointBase() { return endpointBase; }, get endpointUrl() { return endpointUrl; }, get visibleTopics() { return visibleTopics; }, get visibleCodes() { return visibleCodes; }, get matchCount() { return matchCount; }, get successRate() { return successRate; }, get latency() { return latency; }, get latencyWarn() { return latencyWarn; }, get retention() { return retention; }, get maxRows() { return maxRows; }, get report() { return report; }, protocols, get selectedProtocolInfo() { return selectedProtocolInfo; }, guides, docsLinks, DASHBOARD_VERSION };
}

export type HelpStore = ReturnType<typeof createHelpStore>;
