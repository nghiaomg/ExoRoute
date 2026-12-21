import { providerApi, statisticsApi } from '../../lib/api';
import { buildProviderCatalog, filterProviderCatalog, groupProviderCatalog, presetCategory, type ProviderCatalogEntry, type ProviderMetric, type ProviderSort } from './providers.catalog';
import { showDashboardToast } from '../../lib/dashboard-ui';
import type { Translate } from '../../lib/format';
import type { Provider, ProviderKey, ProviderPreset, RequestStatistics, UpstreamProtocol } from '../../lib/types';

export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';

export function createProvidersStore(getTr: () => Translate, onConnectionChange: (state: ConnectionState) => void, onProviderCountChange: (count: number) => void, onOpenDetail?: (id: string) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  let providers = $state<Provider[]>([]);
  let presets = $state<ProviderPreset[]>([]);
  let reloadingPresets = $state(false);
  let loading = $state(true);
  let errorMessage = $state('');
  let generation = 0;

  let search = $state('');
  let statusFilter = $state('all');
  let categoryFilter = $state('all');
  let sortBy = $state<ProviderSort>('priority');
  let viewMode = $state<'cards' | 'table'>('cards');
  let providerStats = $state<RequestStatistics | null>(null);

  let keysOpen = $state(false);
  let keysProvider = $state<Provider | null>(null);
  let keys = $state<ProviderKey[]>([]);
  let keysLoading = $state(false);
  let newKey = $state('');
  let keyBusy = $state(false);

  let deleteOpen = $state(false);
  let deleteTarget = $state<Provider | null>(null);
  let deleteBusy = $state(false);

  let detailProviderId = $state<string | null>(null);

  let testOpen = $state(false);
  let testRows = $state<{ id: string; name: string; state: 'pending' | 'testing' | 'ok' | 'fail'; detail: string }[]>([]);
  let testRunning = $state(false);
  let creatingPresetId = $state<string | null>(null);
  let setupPresetId = $state<string | null>(null);
  let setupDialogOpen = $state(false);
  let createDialogOpen = $state(false);

  const presetById = $derived(new Map(presets.map((p) => [p.id, p])));
  const setupPreset = $derived(setupPresetId ? presetById.get(setupPresetId) ?? null : null);

  const providerCatalog = $derived.by(() => buildProviderCatalog(providers, presets));

  const metricMap = $derived.by(() => {
    const map = new Map<string, ProviderMetric>();
    for (const row of providerStats?.providers.rows ?? []) {
      const provider = providers.find((item) => item.id === row.provider || item.adapter_id === row.provider);
      if (!provider) continue;
      map.set(provider.id, {
        requests: row.requests,
        latency: row.average_latency_ms,
        errorRate: Math.max(0, 100 - row.success_rate),
      });
    }
    return map;
  });

  const filteredProviders = $derived.by(() => filterProviderCatalog(providerCatalog, search, statusFilter, categoryFilter, sortBy, metricMap));

  const enabledCount = $derived(providers.filter((p) => p.enabled).length);
  const totalKeys = $derived(providers.reduce((sum, p) => sum + (p.api_key_count ?? 0), 0));
  const totalModels = $derived(providers.reduce((sum, p) => sum + (p.model_count ?? 0), 0));
  const enabledModels = $derived(providers.filter((p) => p.enabled).reduce((sum, p) => sum + (p.model_count ?? 0), 0));
  const invalidKeys = $derived(providers.reduce((sum, p) => sum + (p.invalid_api_key_count ?? 0), 0));
  const totalRequests = $derived([...metricMap.values()].reduce((sum, metric) => sum + metric.requests, 0));
  const errorRate = $derived.by(() => {
    const metrics = [...metricMap.values()];
    const total = metrics.reduce((sum, metric) => sum + metric.requests, 0);
    return total > 0 ? Math.round(metrics.reduce((sum, metric) => sum + metric.errorRate * metric.requests, 0) / total * 10) / 10 : 0;
  });

  
  const detailLive = $derived.by(() => {
    const id = detailProviderId;
    return id ? providers.find((p) => p.id === id) ?? null : null;
  });

  function providerType(provider: Provider): string {
    return presets.find((p) => p.adapter_id === provider.adapter_id || p.id === provider.adapter_id)?.name ?? provider.adapter_id;
  }

  async function runEntryAction(entry: ProviderCatalogEntry, action: 'details' | 'test' | 'toggle'): Promise<void> {
    const provider = entry.provider
      ? providers.find((item) => item.id === entry.provider?.id)
      : providers.find((item) => item.adapter_id === entry.preset.adapter_id);
    if (!provider) {
      if (!entry.provider) await openPreset(entry.preset.id, action);
      return;
    }
    if (action === 'details') openDetail(provider);
    if (action === 'test') await testProvider(provider);
    if (action === 'toggle') await toggleProvider(provider);
  }

  async function openPreset(presetId: string, action: 'details' | 'test' | 'toggle'): Promise<void> {
    if (creatingPresetId) return;
    const preset = presetById.get(presetId);
    if (!preset) return;

    const endpoint = preset.default_base_url?.trim();
    if (!endpoint) {
      if (action !== 'details') return;
      setupPresetId = presetId;
      setupDialogOpen = true;
      return;
    }

    creatingPresetId = presetId;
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
      setupPresetId = null;
      const providerRows = await load();
      const provider = providerRows?.find((item) => item.id === result.id);
      if (!provider) {
        showDashboardToast(translate('Could not load providers.'));
        return;
      }
      if (action === 'details') openDetail(provider);
      if (action === 'test') await testProvider(provider);
      if (action === 'toggle') showDashboardToast(translate('{name} disabled', { name: provider.name }));
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not save provider.'));
    } finally {
      creatingPresetId = null;
    }
  }

  function openCustomProvider(): void { createDialogOpen = true; }

  const providerGroups = $derived.by(() => groupProviderCatalog(filteredProviders, (key) => translate(key)));

  async function load(): Promise<Provider[] | null> {
    const gen = ++generation;
    loading = true;
    errorMessage = '';
    onConnectionChange('loading');
    try {
      const [providerRows, presetRows] = await Promise.all([providerApi.providers(), providerApi.providerPresets()]);
      if (gen !== generation) return null;
      providers = providerRows;
      presets = presetRows;
      providerStats = await statisticsApi.statistics('1d').catch(() => null);
      if (gen !== generation) return null;
      onProviderCountChange(providerRows.length);
      onConnectionChange('loaded');
      return providerRows;
    } catch (error) {
      if (gen !== generation) return null;
      errorMessage = error instanceof Error ? error.message : translate('Could not load providers.');
      onConnectionChange('error');
      return null;
    } finally {
      if (gen === generation) loading = false;
    }
  }

  async function handleReloadProviderPresets(): Promise<void> {
    if (reloadingPresets) return;
    reloadingPresets = true;
    try {
      const result = await providerApi.reloadProviderPresets();
      presets = await providerApi.providerPresets();
      const overlaid = result.overlaid_providers?.length ?? 0;
      showDashboardToast(translate('Reloaded {count} presets from providers.yaml ({overlaid} overlaid)', { count: result.provider_count, overlaid }));
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not reload providers.yaml'));
    } finally {
      reloadingPresets = false;
    }
  }

  async function toggleProvider(provider: Provider): Promise<void> {
    const next = !provider.enabled;
    providers = providers.map((p) => (p.id === provider.id ? { ...p, enabled: next } : p));
    try {
      await providerApi.updateProvider(provider.id, { enabled: next });
      showDashboardToast(translate(next ? '{name} enabled' : '{name} disabled', { name: provider.name }));
    } catch (error) {
      providers = providers.map((p) => (p.id === provider.id ? { ...p, enabled: !next } : p));
      showDashboardToast(error instanceof Error ? error.message : translate('Update failed'));
    }
  }

  async function openKeys(provider: Provider): Promise<void> {
    if (provider.capabilities?.api_keys === false) return;
    keysProvider = provider;
    keys = [];
    newKey = '';
    keysOpen = true;
    keysLoading = true;
    try {
      const page = provider.capabilities?.oauth_accounts
        ? await providerApi.providerKeys(provider.id, undefined, undefined, 'api_key')
        : await providerApi.providerKeys(provider.id);
      keys = page.keys;
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not load keys'));
    } finally {
      keysLoading = false;
    }
  }

  async function addKey(): Promise<void> {
    const value = newKey.trim();
    if (!keysProvider || !value || keyBusy) return;
    keyBusy = true;
    try {
      const res = await providerApi.createProviderKey(keysProvider.id, undefined, value);
      newKey = '';
      showDashboardToast(res.test_passed ? translate('Key added — test passed') : translate('Key added — test {status}', { status: res.status ?? 'failed' }));
      const page = keysProvider.capabilities?.oauth_accounts
        ? await providerApi.providerKeys(keysProvider.id, undefined, undefined, 'api_key')
        : await providerApi.providerKeys(keysProvider.id);
      keys = page.keys;
      await load();
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not add key'));
    } finally {
      keyBusy = false;
    }
  }

  async function removeKey(key: ProviderKey): Promise<void> {
    if (!keysProvider) return;
    try {
      await providerApi.deleteProviderKey(keysProvider.id, key.id);
      keys = keys.filter((k) => k.id !== key.id);
      showDashboardToast(translate('Key removed'));
      await load();
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not remove key'));
    }
  }

  function openDelete(provider: Provider): void {
    if (provider.adapter_id !== 'generic') return;
    deleteTarget = provider;
    deleteOpen = true;
  }

  
  async function finishPresetSetup(providerId: string): Promise<void> {
    const providerRows = await load();
    const provider = providerRows?.find((item) => item.id === providerId);
    if (provider) openDetail(provider);
  }

  function openDetail(provider: Provider): void {
    detailProviderId = provider.id;
    onOpenDetail?.(provider.id);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function closeDetail(): void {
    detailProviderId = null;
  }


  
  function closeDetailThen(action: (provider: Provider) => void): void {
    const provider = detailLive;
    closeDetail();
    if (provider) action(provider);
  }

  async function confirmDelete(): Promise<void> {
    if (!deleteTarget || deleteBusy) return;
    deleteBusy = true;
    try {
      await providerApi.deleteProvider(deleteTarget.id);
      providers = providers.filter((p) => p.id !== deleteTarget?.id);
      onProviderCountChange(providers.length);
      showDashboardToast(translate('Provider "{name}" deleted', { name: deleteTarget.name }));
      deleteOpen = false;
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not delete provider'));
    } finally {
      deleteBusy = false;
    }
  }

  async function syncModels(): Promise<void> {
    const targets = providers.filter((p) => p.enabled);
    if (!targets.length) { showDashboardToast(translate('No enabled providers to sync')); return; }
    let imported = 0;
    for (const p of targets) {
      try {
        const res = await providerApi.importProviderModels(p.id);
        imported += res.models?.length ?? 0;
      } catch {  }
    }
    showDashboardToast(translate('Model sync complete — {count} refreshed', { count: imported || translate('catalog') }));
    await load();
  }

  async function testTargets(targets: Provider[]): Promise<void> {
    if (!targets.length || testRunning) return;
    testRows = targets.map((p) => ({ id: p.id, name: p.name, state: 'pending', detail: '' }));
    testRunning = true;
    testOpen = true;
    for (let i = 0; i < testRows.length; i++) {
      const row = testRows[i];
      testRows[i] = { ...row, state: 'testing', detail: translate('testing…') };
      testRows = [...testRows];
      try {
        const catalog = await providerApi.providerModels(row.id, { limit: 1 });
        const count = catalog.models?.length ?? 0;
        testRows[i] = {
          ...testRows[i],
          state: 'ok',
          detail: count ? `${translate('available')} · ${count} ${translate('models')}` : translate('No models found yet'),
        };
      } catch {
        testRows[i] = { ...testRows[i], state: 'fail', detail: translate('unreachable') };
      }
      testRows = [...testRows];
    }
    testRunning = false;
  }

  async function testProvider(provider: Provider): Promise<void> { await testTargets([provider]); }

  async function runAllTests(): Promise<void> { await testTargets(providers.filter((p) => p.enabled)); }

  function clearFilters(): void {
    search = '';
    statusFilter = 'all';
    categoryFilter = 'all';
  }

  function fmtKeys(provider: Provider): string {
    const n = provider.api_key_count ?? 0;
    return translate(n === 1 ? '{count} key' : '{count} keys', { count: n });
  }

  function fmtLastUsed(key: ProviderKey): string {
    if (!key.last_used_at) return translate('never used');
    const diff = Date.now() - new Date(key.last_used_at).getTime();
    if (diff < 60_000) return translate('just now');
    if (diff < 3_600_000) return translate('{count}m ago', { count: Math.floor(diff / 60_000) });
    if (diff < 86_400_000) return translate('{count}h ago', { count: Math.floor(diff / 3_600_000) });
    return translate('{count}d ago', { count: Math.floor(diff / 86_400_000) });
  }

  function dispose() { generation += 1; }
  function mount() { void load(); return () => {}; }
  return { dispose, mount, get providers() { return providers; }, set providers(value: typeof providers) { providers = value; }, get presets() { return presets; }, set presets(value: typeof presets) { presets = value; }, get reloadingPresets() { return reloadingPresets; }, set reloadingPresets(value: typeof reloadingPresets) { reloadingPresets = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get search() { return search; }, set search(value: typeof search) { search = value; }, get statusFilter() { return statusFilter; }, set statusFilter(value: typeof statusFilter) { statusFilter = value; }, get categoryFilter() { return categoryFilter; }, set categoryFilter(value: typeof categoryFilter) { categoryFilter = value; }, get sortBy() { return sortBy; }, set sortBy(value: typeof sortBy) { sortBy = value; }, get viewMode() { return viewMode; }, set viewMode(value: typeof viewMode) { viewMode = value; }, get keysOpen() { return keysOpen; }, set keysOpen(value: typeof keysOpen) { keysOpen = value; }, get keysProvider() { return keysProvider; }, set keysProvider(value: typeof keysProvider) { keysProvider = value; }, get keys() { return keys; }, set keys(value: typeof keys) { keys = value; }, get keysLoading() { return keysLoading; }, set keysLoading(value: typeof keysLoading) { keysLoading = value; }, get newKey() { return newKey; }, set newKey(value: typeof newKey) { newKey = value; }, get keyBusy() { return keyBusy; }, set keyBusy(value: typeof keyBusy) { keyBusy = value; }, get deleteOpen() { return deleteOpen; }, set deleteOpen(value: typeof deleteOpen) { deleteOpen = value; }, get deleteTarget() { return deleteTarget; }, set deleteTarget(value: typeof deleteTarget) { deleteTarget = value; }, get deleteBusy() { return deleteBusy; }, set deleteBusy(value: typeof deleteBusy) { deleteBusy = value; }, get detailProviderId() { return detailProviderId; }, set detailProviderId(value: typeof detailProviderId) { detailProviderId = value; }, get testOpen() { return testOpen; }, set testOpen(value: typeof testOpen) { testOpen = value; }, get testRows() { return testRows; }, set testRows(value: typeof testRows) { testRows = value; }, get testRunning() { return testRunning; }, set testRunning(value: typeof testRunning) { testRunning = value; }, get creatingPresetId() { return creatingPresetId; }, set creatingPresetId(value: typeof creatingPresetId) { creatingPresetId = value; }, get setupPresetId() { return setupPresetId; }, set setupPresetId(value: typeof setupPresetId) { setupPresetId = value; }, get setupDialogOpen() { return setupDialogOpen; }, set setupDialogOpen(value: typeof setupDialogOpen) { setupDialogOpen = value; }, get createDialogOpen() { return createDialogOpen; }, set createDialogOpen(value: typeof createDialogOpen) { createDialogOpen = value; }, get presetById() { return presetById; }, get setupPreset() { return setupPreset; }, get providerCatalog() { return providerCatalog; }, get filteredProviders() { return filteredProviders; }, get enabledCount() { return enabledCount; }, get totalKeys() { return totalKeys; }, get totalModels() { return totalModels; }, get enabledModels() { return enabledModels; }, get invalidKeys() { return invalidKeys; }, get totalRequests() { return totalRequests; }, get errorRate() { return errorRate; }, get metricMap() { return metricMap; }, get detailLive() { return detailLive; }, get providerGroups() { return providerGroups; }, providerType, presetCategory, runEntryAction, openCustomProvider, load, handleReloadProviderPresets, toggleProvider, openKeys, addKey, removeKey, openDelete, finishPresetSetup, openDetail, closeDetail, closeDetailThen, confirmDelete, syncModels, testProvider, runAllTests, clearFilters, fmtKeys, fmtLastUsed };
}

export type ProvidersStore = ReturnType<typeof createProvidersStore>;
