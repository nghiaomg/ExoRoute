import { createMemo } from 'solid-js';
import { createStore } from 'solid-js/store';
import { providerApi, statisticsApi } from '../../lib/api';
import { showDashboardToast } from '../../lib/dashboard-ui';
import type { Translate } from '../../lib/format';
import type { Provider, ProviderPreset, RequestStatistics, UpstreamProtocol } from '../../lib/types';
import { buildProviderCatalog, filterProviderCatalog, presetCategory, type ProviderCatalogEntry, type ProviderMetric, type ProviderSort } from './providers.catalog';

export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';
export interface ProviderTestRow {
  id: string;
  name: string;
  state: 'pending' | 'testing' | 'ok' | 'fail';
  detail: string;
}

export function createProvidersStore(
  getTr: () => Translate,
  onConnectionChange: (state: ConnectionState) => void,
  onProviderCountChange: (count: number) => void,
  onOpenDetail?: (id: string) => void,
) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const [state, setState] = createStore({
    providers: [] as Provider[],
    presets: [] as ProviderPreset[],
    providerStats: null as RequestStatistics | null,
    loading: true,
    errorMessage: '',
    reloadingPresets: false,
    search: '',
    statusFilter: 'all',
    categoryFilter: 'all',
    sortBy: 'priority' as ProviderSort,
    viewMode: 'cards' as 'cards' | 'table',
    testOpen: false,
    testRows: [] as ProviderTestRow[],
    testRunning: false,
    creatingPresetId: null as string | null,
    setupPresetId: null as string | null,
    setupDialogOpen: false,
    createDialogOpen: false,
    deleteOpen: false,
    deleteTarget: null as Provider | null,
    deleteBusy: false,
  });
  let generation = 0;

  const presetById = createMemo(() => new Map(state.presets.map((preset) => [preset.id, preset])));
  const setupPreset = createMemo(() => (state.setupPresetId ? presetById().get(state.setupPresetId) ?? null : null));
  const providerCatalog = createMemo(() => buildProviderCatalog(state.providers, state.presets));
  const metricMap = createMemo(() => {
    const map = new Map<string, ProviderMetric>();
    for (const row of state.providerStats?.providers.rows ?? []) {
      const provider = state.providers.find((item) => item.id === row.provider || item.adapter_id === row.provider);
      if (!provider) continue;
      map.set(provider.id, {
        requests: row.requests,
        latency: row.average_latency_ms,
        errorRate: Math.max(0, Math.round((100 - row.success_rate) * 10) / 10),
      });
    }
    return map;
  });
  const filteredProviders = createMemo(() => filterProviderCatalog(
    providerCatalog(), state.search, state.statusFilter, state.categoryFilter, state.sortBy, metricMap(),
  ));
  const enabledCount = createMemo(() => state.providers.filter((provider) => provider.enabled).length);
  const totalKeys = createMemo(() => state.providers.reduce((sum, provider) => sum + (provider.api_key_count ?? 0), 0));
  const totalModels = createMemo(() => state.providers.reduce((sum, provider) => sum + (provider.model_count ?? 0), 0));
  const enabledModels = createMemo(() => state.providers.filter((provider) => provider.enabled).reduce((sum, provider) => sum + (provider.model_count ?? 0), 0));
  const invalidKeys = createMemo(() => state.providers.reduce((sum, provider) => sum + (provider.invalid_api_key_count ?? 0), 0));
  const totalRequests = createMemo(() => [...metricMap().values()].reduce((sum, metric) => sum + metric.requests, 0));
  const errorRate = createMemo(() => {
    const metrics = [...metricMap().values()];
    const requests = metrics.reduce((sum, metric) => sum + metric.requests, 0);
    return requests > 0 ? Math.round(metrics.reduce((sum, metric) => sum + metric.errorRate * metric.requests, 0) / requests * 10) / 10 : 0;
  });

  function openDetail(provider: Provider): void {
    onOpenDetail?.(provider.id);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  async function load(): Promise<Provider[] | null> {
    const current = ++generation;
    setState({ loading: true, errorMessage: '' });
    onConnectionChange('loading');
    try {
      const [providers, presets] = await Promise.all([providerApi.providers(), providerApi.providerPresets()]);
      if (current !== generation) return null;
      setState({ providers, presets });
      const providerStats = await statisticsApi.statistics('1d').catch(() => null);
      if (current !== generation) return null;
      setState('providerStats', providerStats);
      onProviderCountChange(providers.length);
      onConnectionChange('loaded');
      return providers;
    } catch (error) {
      if (current !== generation) return null;
      setState('errorMessage', error instanceof Error ? error.message : translate('Could not load providers.'));
      onConnectionChange('error');
      return null;
    } finally {
      if (current === generation) setState('loading', false);
    }
  }

  async function handleReloadProviderPresets(): Promise<void> {
    if (state.reloadingPresets) return;
    setState('reloadingPresets', true);
    try {
      const result = await providerApi.reloadProviderPresets();
      setState('presets', await providerApi.providerPresets());
      showDashboardToast(translate('Reloaded {count} presets from providers.yaml ({overlaid} overlaid)', {
        count: result.provider_count,
        overlaid: result.overlaid_providers?.length ?? 0,
      }));
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not reload providers.yaml'));
    } finally {
      setState('reloadingPresets', false);
    }
  }

  async function toggleProvider(provider: Provider): Promise<void> {
    const next = !provider.enabled;
    const index = state.providers.findIndex((item) => item.id === provider.id);
    if (index < 0) return;
    setState('providers', index, 'enabled', next);
    try {
      await providerApi.updateProvider(provider.id, { enabled: next });
      showDashboardToast(translate(next ? '{name} enabled' : '{name} disabled', { name: provider.name }));
    } catch (error) {
      setState('providers', index, 'enabled', !next);
      showDashboardToast(error instanceof Error ? error.message : translate('Update failed'));
    }
  }

  async function testTargets(targets: Provider[]): Promise<void> {
    if (!targets.length || state.testRunning) return;
    setState({
      testRows: targets.map((provider) => ({ id: provider.id, name: provider.name, state: 'pending', detail: '' })),
      testRunning: true,
      testOpen: true,
    });
    for (let index = 0; index < targets.length; index += 1) {
      const provider = targets[index];
      setState('testRows', index, { id: provider.id, name: provider.name, state: 'testing', detail: translate('testing…') });
      try {
        const catalog = await providerApi.providerModels(provider.id, { limit: 1 });
        const count = catalog.models?.length ?? 0;
        setState('testRows', index, {
          id: provider.id,
          name: provider.name,
          state: 'ok',
          detail: count ? `${translate('available')} · ${count} ${translate('models')}` : translate('No models found yet'),
        });
      } catch {
        setState('testRows', index, { id: provider.id, name: provider.name, state: 'fail', detail: translate('unreachable') });
      }
    }
    setState('testRunning', false);
  }

  async function runEntryAction(entry: ProviderCatalogEntry, action: 'details' | 'test' | 'toggle'): Promise<void> {
    const provider = entry.provider
      ? state.providers.find((item) => item.id === entry.provider?.id)
      : state.providers.find((item) => item.adapter_id === entry.preset.adapter_id);
    if (provider) {
      if (action === 'details') openDetail(provider);
      if (action === 'test') await testTargets([provider]);
      if (action === 'toggle') await toggleProvider(provider);
      return;
    }
    await openPreset(entry.preset.id, action);
  }

  async function openPreset(presetId: string, action: 'details' | 'test' | 'toggle'): Promise<void> {
    if (state.creatingPresetId) return;
    const preset = presetById().get(presetId);
    if (!preset) return;
    const endpoint = preset.default_base_url?.trim();
    if (!endpoint) {
      if (action === 'details') {
        setState({ setupPresetId: presetId, setupDialogOpen: true });
      }
      return;
    }
    setState('creatingPresetId', presetId);
    try {
      const result = await providerApi.createProvider({
        adapter_id: preset.adapter_id,
        name: preset.name,
        base_url: endpoint,
        logo_url: preset.default_logo_url ?? null,
        model_prefix: preset.default_model_prefix || undefined,
        enabled: action !== 'toggle',
        auth_type: preset.supported_auth_types.includes('none') ? 'none' : preset.default_auth_type,
        api_keys: [],
        preferred_protocol: preset.default_preferred_protocol,
        supported_protocols: preset.default_supported_protocols as UpstreamProtocol[],
      });
      const providers = await load();
      const created = providers?.find((item) => item.id === result.id);
      if (!created) {
        showDashboardToast(translate('Could not load providers.'));
        return;
      }
      if (action === 'details') openDetail(created);
      if (action === 'test') await testTargets([created]);
      if (action === 'toggle') showDashboardToast(translate('{name} disabled', { name: created.name }));
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not save provider.'));
    } finally {
      setState('creatingPresetId', null);
    }
  }

  function openCustomProvider(): void { setState('createDialogOpen', true); }
  function closePresetSetup(): void { setState({ setupDialogOpen: false, setupPresetId: null }); }

  async function finishProviderSetup(providerId: string): Promise<void> {
    const providers = await load();
    const provider = providers?.find((item) => item.id === providerId);
    if (provider) openDetail(provider);
  }

  function openDelete(provider: Provider): void {
    if (provider.adapter_id !== 'generic') return;
    setState({ deleteTarget: provider, deleteOpen: true });
  }

  async function confirmDelete(): Promise<void> {
    const target = state.deleteTarget;
    if (!target || state.deleteBusy) return;
    setState('deleteBusy', true);
    try {
      await providerApi.deleteProvider(target.id);
      setState('providers', (providers) => providers.filter((provider) => provider.id !== target.id));
      onProviderCountChange(state.providers.length);
      showDashboardToast(translate('Provider "{name}" deleted', { name: target.name }));
      setState({ deleteOpen: false, deleteTarget: null });
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not delete provider'));
    } finally {
      setState('deleteBusy', false);
    }
  }

  function clearFilters(): void { setState({ search: '', statusFilter: 'all', categoryFilter: 'all' }); }
  function fmtKeys(provider: Provider): string {
    const count = provider.api_key_count ?? 0;
    return translate(count === 1 ? '{count} key' : '{count} keys', { count });
  }
  function dispose(): void { generation += 1; }
  function mount(): () => void { void load(); return () => dispose(); }

  return {
    mount,
    dispose,
    load,
    handleReloadProviderPresets,
    openDetail,
    toggleProvider,
    runEntryAction,
    openCustomProvider,
    closePresetSetup,
    finishProviderSetup,
    openDelete,
    confirmDelete,
    clearFilters,
    fmtKeys,
    async runAllTests() { await testTargets(state.providers.filter((provider) => provider.enabled)); },
    closeTest() { setState('testOpen', false); },
    get providers() { return state.providers; },
    get presets() { return state.presets; },
    get loading() { return state.loading; },
    get errorMessage() { return state.errorMessage; },
    get reloadingPresets() { return state.reloadingPresets; },
    get search() { return state.search; },
    set search(value: string) { setState('search', value); },
    get statusFilter() { return state.statusFilter; },
    set statusFilter(value: string) { setState('statusFilter', value); },
    get categoryFilter() { return state.categoryFilter; },
    set categoryFilter(value: string) { setState('categoryFilter', value); },
    get sortBy() { return state.sortBy; },
    set sortBy(value: ProviderSort) { setState('sortBy', value); },
    get viewMode() { return state.viewMode; },
    set viewMode(value: 'cards' | 'table') { setState('viewMode', value); },
    get testOpen() { return state.testOpen; },
    get testRows() { return state.testRows; },
    get testRunning() { return state.testRunning; },
    get creatingPresetId() { return state.creatingPresetId; },
    get setupPreset() { return setupPreset(); },
    get setupDialogOpen() { return state.setupDialogOpen; },
    set setupDialogOpen(value: boolean) { setState('setupDialogOpen', value); },
    get createDialogOpen() { return state.createDialogOpen; },
    set createDialogOpen(value: boolean) { setState('createDialogOpen', value); },
    get deleteOpen() { return state.deleteOpen; },
    set deleteOpen(value: boolean) { setState('deleteOpen', value); },
    get deleteTarget() { return state.deleteTarget; },
    get deleteBusy() { return state.deleteBusy; },
    get filteredProviders() { return filteredProviders(); },
    get metricMap() { return metricMap(); },
    get enabledCount() { return enabledCount(); },
    get totalKeys() { return totalKeys(); },
    get totalModels() { return totalModels(); },
    get enabledModels() { return enabledModels(); },
    get invalidKeys() { return invalidKeys(); },
    get totalRequests() { return totalRequests(); },
    get errorRate() { return errorRate(); },
    presetCategory,
  };
}

export type ProvidersStore = ReturnType<typeof createProvidersStore>;
