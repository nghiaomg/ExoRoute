import { createMemo } from 'solid-js';
import { createStore } from 'solid-js/store';
import { apiKeyApi, providerApi, statisticsApi } from '../../lib/api';
import { isoToLocalInput, localInputToIso, microsToUsd, usdToMicros, type ApiKeyExportFormat, type ApiKeyExportRange } from '../../lib/api/endpoints/api-keys';
import { copyText } from '../../lib/browser/clipboard';
import { downloadBlobFile } from '../../lib/browser/download';
import { localizedError } from '../../lib/errors';
import { formatCostMicroUsd, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPageRoute } from '../../lib/navigation/navigation';
import type { GatewayApiKey, RequestStatistics } from '../../lib/types';
import { showDashboardToast } from '../../lib/ui/dashboard-ui';
import { modelRulesText, parseModelRules } from './scope';
import { EMPTY_METRICS, filterAndSortKeys, formatIdleLabel, isExpired, isStale, KEY_RANGES, type KeyMetrics, type KeyRange, type KeyScopeFilter, type KeySort, type KeyStatus } from './api-keys.data';

interface ApiKeysState {
  keys: GatewayApiKey[];
  nextCursor: string | null;
  stats: RequestStatistics | null;
  providerOptions: Array<{ id: string; name: string }>;
  metrics: Record<string, KeyMetrics>;
  loading: boolean;
  error: string;
  searchQuery: string;
  statusFilter: KeyStatus | 'all';
  scopeFilter: KeyScopeFilter;
  sortBy: KeySort;
  range: KeyRange;
  keyDialogOpen: boolean;
  editDialogOpen: boolean;
  confirmDialogOpen: boolean;
  newName: string;
  newModels: string;
  newProviders: string[];
  newBudget: string;
  newExpiresAt: string;
  newRpm: string;
  newPriority: boolean;
  createdKey: { name: string; key: string } | null;
  editTarget: GatewayApiKey | null;
  editName: string;
  editModels: string;
  editProviders: string[];
  editEnabled: boolean;
  editBudget: string;
  editExpiresAt: string;
  editRpm: string;
  editPriority: boolean;
  editCapture: string;
  confirmTarget: GatewayApiKey | null;
  confirmMode: 'disable' | 'delete';
  rotateTarget: GatewayApiKey | null;
  rotateDialogOpen: boolean;
  menuKey: string | null;
  secretDialogOpen: boolean;
  busy: boolean;
}

export function createApiKeysStore(getTr: () => Translate, getLocale: () => Locale, getPage: () => DashboardPageRoute, onNavigate: (page: DashboardPageRoute) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const [state, setState] = createStore<ApiKeysState>({
    keys: [], nextCursor: null, stats: null, providerOptions: [], metrics: {}, loading: true, error: '',
    searchQuery: '', statusFilter: 'all', scopeFilter: 'all', sortBy: 'traffic', range: '1d',
    keyDialogOpen: false, editDialogOpen: false, confirmDialogOpen: false,
    newName: '', newModels: '', newProviders: [], newBudget: '', newExpiresAt: '', newRpm: '', newPriority: false, createdKey: null,
    editTarget: null, editName: '', editModels: '', editProviders: [], editEnabled: true, editBudget: '', editExpiresAt: '', editRpm: '', editPriority: false, editCapture: '',
    confirmTarget: null, confirmMode: 'disable', rotateTarget: null, rotateDialogOpen: false, menuKey: null, secretDialogOpen: false, busy: false,
  });
  let controller: AbortController | null = null;

  const detailRouteId = createMemo(() => {
    const page = String(getPage());
    return page.startsWith('api-key-detail:') ? page.slice('api-key-detail:'.length) : page.startsWith('api-key-detail/') ? page.slice('api-key-detail/'.length) : null;
  });
  const detailKey = createMemo(() => {
    const id = detailRouteId();
    return id ? state.keys.find((key) => key.id === id) ?? null : null;
  });
  const visibleKeys = createMemo(() => filterAndSortKeys(state.keys, { query: state.searchQuery, status: state.statusFilter, scope: state.scopeFilter, sort: state.sortBy }, state.metrics));
  const activeCount = createMemo(() => state.keys.filter((key) => key.enabled).length);
  const pausedCount = createMemo(() => state.keys.filter((key) => !key.enabled).length);
  const staleCount = createMemo(() => state.keys.filter((key) => isStale(key)).length);
  const failingCount = createMemo(() => state.keys.filter((key) => (state.metrics[key.id]?.failures ?? 0) > 0).length);
  const recordedRequests = createMemo(() => state.keys.reduce((sum, key) => sum + (state.metrics[key.id]?.requests ?? key.request_count ?? 0), 0));
  const monthlySpend = createMemo(() => state.keys.reduce((sum, key) => sum + (key.spent_cost_micro_usd ?? 0), 0));
  const limitedBudget = createMemo(() => state.keys.reduce((sum, key) => sum + (key.max_cost_micro_usd ?? 0), 0));
  const unlimitedKeys = createMemo(() => state.keys.filter((key) => key.max_cost_micro_usd == null).length);
  const expiredCount = createMemo(() => state.keys.filter((key) => isExpired(key)).length);

  function statusLabel(key: GatewayApiKey): string {
    if (isExpired(key)) return translate('Expired');
    return key.enabled ? translate('Active') : translate('Paused');
  }
  function failureTone(failures: number, requests: number): 'mild' | 'strong' { return requests > 0 && failures / requests >= 0.05 ? 'strong' : 'mild'; }
  function idleText(key: GatewayApiKey): string { return formatIdleLabel(key, tr); }
  function clearFilters(): void { setState({ searchQuery: '', statusFilter: 'all', scopeFilter: 'all' }); }

  async function loadMetrics(signal?: AbortSignal): Promise<void> {
    const ids = state.keys.map((key) => key.id);
    if (!ids.length) { setState('metrics', {}); return; }
    try {
      const summaries = await apiKeyApi.apiKeySummaries(ids, state.range as RequestStatistics['range'], signal);
      if (signal?.aborted) return;
      const next: Record<string, KeyMetrics> = {};
      for (const key of state.keys) {
        const summary = summaries.keys.find((row) => row.api_key_id === key.id);
        next[key.id] = summary ? {
          requests: summary.total_requests,
          tokens: summary.input_tokens + summary.output_tokens + summary.cached_tokens,
          failures: summary.failures,
          successRate: summary.success_rate,
          loaded: true,
          error: false,
        } : { ...EMPTY_METRICS, error: true };
      }
      setState('metrics', next);
    } catch {
      if (signal?.aborted) return;
      const next: Record<string, KeyMetrics> = {};
      for (const key of state.keys) next[key.id] = { ...EMPTY_METRICS, error: true };
      setState('metrics', next);
    }
  }

  async function load(signal?: AbortSignal): Promise<void> {
    setState({ loading: true, error: '' });
    try {
      const [page, stats, providerList] = await Promise.all([
        apiKeyApi.apiKeys({ range: state.range }, signal),
        statisticsApi.statistics(state.range, signal).catch(() => null),
        providerApi.providers().catch(() => []),
      ]);
      if (signal?.aborted) return;
      setState('keys', page.api_keys);
      setState('nextCursor', page.next_cursor ?? null);
      setState('stats', stats);
      setState('providerOptions', providerList.map((provider) => ({ id: provider.id, name: provider.name })));
      await loadMetrics(signal);
    } catch (cause) {
      if (signal?.aborted) return;
      setState('error', localizedError(cause, 'Could not load API keys.', tr));
    } finally {
      if (!signal?.aborted) setState('loading', false);
    }
  }

  async function changeRange(next: KeyRange): Promise<void> {
    if (next === state.range) return;
    setState('range', next);
    controller?.abort();
    controller = new AbortController();
    await load(controller.signal);
  }
  function mount(): () => void {
    controller = new AbortController();
    void load(controller.signal);
    return dispose;
  }
  function dispose(): void { controller?.abort(); controller = null; }

  function openCreate(): void {
    setState({ newName: '', newModels: '', newProviders: [], newBudget: '', newExpiresAt: '', newRpm: '', newPriority: false, createdKey: null, keyDialogOpen: true });
  }
  function createScopePayload() {
    const scope: { allowed_models: string[]; allowed_provider_ids: string[]; max_cost_micro_usd?: number | null; expires_at?: string | null; rpm?: number | null; priority?: boolean } = {
      allowed_models: parseModelRules(state.newModels), allowed_provider_ids: state.newProviders,
    };
    if (state.newBudget.trim()) scope.max_cost_micro_usd = usdToMicros(state.newBudget);
    if (state.newExpiresAt.trim()) scope.expires_at = localInputToIso(state.newExpiresAt);
    if (state.newRpm.trim()) scope.rpm = Number(state.newRpm);
    if (state.newPriority) scope.priority = true;
    return scope;
  }
  async function submitCreate(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!state.newName.trim() || state.busy) return;
    setState({ busy: true, error: '' });
    try {
      const created = await apiKeyApi.createApiKey(state.newName.trim(), createScopePayload());
      setState({ createdKey: { name: created.name, key: created.key }, keyDialogOpen: false, secretDialogOpen: true });
      showDashboardToast(translate('API key created — copy it now, it is shown once'));
      await load(controller?.signal);
    } catch (cause) {
      showDashboardToast(localizedError(cause, 'Could not create API key.', tr));
    } finally { setState('busy', false); }
  }
  async function copyValue(text: string, label: string): Promise<void> {
    try { if (!(await copyText(text))) throw new Error('clipboard unavailable'); showDashboardToast(translate('{label} copied', { label })); }
    catch { showDashboardToast(translate('Copy failed')); }
  }
  function openEdit(key: GatewayApiKey): void {
    setState({ editTarget: key, editName: key.name, editModels: modelRulesText(key.allowed_models), editProviders: [...(key.allowed_provider_ids ?? [])], editEnabled: key.enabled, editBudget: microsToUsd(key.max_cost_micro_usd), editExpiresAt: isoToLocalInput(key.expires_at), editRpm: key.rpm == null ? '' : String(key.rpm), editPriority: key.priority === true, editCapture: '', editDialogOpen: true });
  }
  async function submitEdit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const target = state.editTarget;
    if (!target || state.busy) return;
    setState({ busy: true, error: '' });
    try {
      await apiKeyApi.updateApiKey(target.id, {
        name: state.editName.trim() || undefined,
        enabled: state.editEnabled,
        allowed_models: parseModelRules(state.editModels),
        allowed_provider_ids: state.editProviders,
        max_cost_micro_usd: state.editBudget.trim() ? usdToMicros(state.editBudget) : null,
        expires_at: state.editExpiresAt.trim() ? localInputToIso(state.editExpiresAt) : null,
        rpm: state.editRpm.trim() ? Number(state.editRpm) : null,
        priority: state.editPriority,
        capture_hours: state.editCapture ? Number(state.editCapture) : undefined,
      });
      setState('editDialogOpen', false);
      showDashboardToast(translate('Key updated'));
      await load(controller?.signal);
    } catch (cause) { showDashboardToast(localizedError(cause, 'Could not update API key.', tr)); }
    finally { setState('busy', false); }
  }
  async function toggleEnabled(key: GatewayApiKey): Promise<void> {
    if (state.busy) return;
    setState('busy', true);
    try { await apiKeyApi.updateApiKey(key.id, { enabled: !key.enabled }); showDashboardToast(translate('Key updated')); await load(controller?.signal); }
    catch (cause) { showDashboardToast(localizedError(cause, 'Action failed.', tr)); }
    finally { setState('busy', false); }
  }
  function askConfirm(key: GatewayApiKey, mode: 'disable' | 'delete'): void { setState({ confirmTarget: key, confirmMode: mode, confirmDialogOpen: true }); }
  async function runConfirm(): Promise<void> {
    const target = state.confirmTarget;
    if (!target || state.busy) return;
    setState('busy', true);
    try {
      if (state.confirmMode === 'delete') {
        await apiKeyApi.deleteApiKey(target.id);
        if (detailKey()?.id === target.id) onNavigate('api-keys');
        showDashboardToast(translate('Deleted "{name}"', { name: target.name }));
      } else {
        await apiKeyApi.updateApiKey(target.id, { enabled: false });
        showDashboardToast(translate('Disabled "{name}"', { name: target.name }));
      }
      setState('confirmDialogOpen', false);
      await load(controller?.signal);
    } catch (cause) { showDashboardToast(localizedError(cause, 'Action failed.', tr)); }
    finally { setState('busy', false); }
  }
  function openRotate(key: GatewayApiKey): void { setState({ rotateTarget: key, rotateDialogOpen: true }); }
  function toggleMenu(id: string): void { setState('menuKey', state.menuKey === id ? null : id); }
  function closeMenu(): void { setState('menuKey', null); }
  function closeSecret(): void { setState({ secretDialogOpen: false, createdKey: null }); }
  async function runRotate(): Promise<void> {
    const target = state.rotateTarget;
    if (!target || state.busy) return;
    setState('busy', true);
    try {
      const rotated = await apiKeyApi.rotateApiKey(target.id);
      setState({ createdKey: { name: rotated.name || target.name, key: rotated.key }, rotateDialogOpen: false, secretDialogOpen: true });
    } catch (cause) {
      showDashboardToast(localizedError(cause, 'Could not rotate the API key. The previous key may no longer work — check the key list.', tr));
    } finally { setState('busy', false); }
  }
  async function exportKey(key: GatewayApiKey, format: ApiKeyExportFormat): Promise<void> {
    const exportRange: Record<KeyRange, ApiKeyExportRange> = { '1d': '24h', '7d': '7d', '30d': '30d' };
    try { const blob = await apiKeyApi.exportApiKey(key.id, format, exportRange[state.range]); downloadBlobFile(`exoroute-${key.name}-${exportRange[state.range]}.${format}`, blob); }
    catch (cause) { showDashboardToast(localizedError(cause, 'Export failed.', tr)); }
  }

  return {
    mount, dispose, load, loadMetrics, changeRange, openCreate, submitCreate, copyValue, openEdit, submitEdit, toggleEnabled, askConfirm, runConfirm, openRotate, runRotate, exportKey, closeSecret, toggleMenu, closeMenu, clearFilters, statusLabel, failureTone, idleText, isExpired,
    get keys() { return state.keys; }, set keys(value: GatewayApiKey[]) { setState('keys', value); },
    get nextCursor() { return state.nextCursor; }, set nextCursor(value: string | null) { setState('nextCursor', value); },
    get stats() { return state.stats; }, set stats(value: RequestStatistics | null) { setState('stats', value); },
    get providerOptions() { return state.providerOptions; }, set providerOptions(value: Array<{ id: string; name: string }>) { setState('providerOptions', value); },
    get metrics() { return state.metrics; }, set metrics(value: Record<string, KeyMetrics>) { setState('metrics', value); },
    get loading() { return state.loading; }, set loading(value: boolean) { setState('loading', value); },
    get error() { return state.error; }, set error(value: string) { setState('error', value); },
    get searchQuery() { return state.searchQuery; }, set searchQuery(value: string) { setState('searchQuery', value); },
    get statusFilter() { return state.statusFilter; }, set statusFilter(value: KeyStatus | 'all') { setState('statusFilter', value); },
    get scopeFilter() { return state.scopeFilter; }, set scopeFilter(value: KeyScopeFilter) { setState('scopeFilter', value); },
    get sortBy() { return state.sortBy; }, set sortBy(value: KeySort) { setState('sortBy', value); },
    get range() { return state.range; }, set range(value: KeyRange) { setState('range', value); },
    get keyDialogOpen() { return state.keyDialogOpen; }, set keyDialogOpen(value: boolean) { setState('keyDialogOpen', value); },
    get editDialogOpen() { return state.editDialogOpen; }, set editDialogOpen(value: boolean) { setState('editDialogOpen', value); },
    get confirmDialogOpen() { return state.confirmDialogOpen; }, set confirmDialogOpen(value: boolean) { setState('confirmDialogOpen', value); },
    get newName() { return state.newName; }, set newName(value: string) { setState('newName', value); },
    get newModels() { return state.newModels; }, set newModels(value: string) { setState('newModels', value); },
    get newProviders() { return state.newProviders; }, set newProviders(value: string[]) { setState('newProviders', value); },
    get newBudget() { return state.newBudget; }, set newBudget(value: string) { setState('newBudget', value); },
    get newExpiresAt() { return state.newExpiresAt; }, set newExpiresAt(value: string) { setState('newExpiresAt', value); },
    get newPriority() { return state.newPriority; }, set newPriority(value: boolean) { setState('newPriority', value); },
    get editCapture() { return state.editCapture; }, set editCapture(value: string) { setState('editCapture', value); },
    get editPriority() { return state.editPriority; }, set editPriority(value: boolean) { setState('editPriority', value); },
    get newRpm() { return state.newRpm; }, set newRpm(value: string) { setState('newRpm', value); },
    get createdKey() { return state.createdKey; }, set createdKey(value: { name: string; key: string } | null) { setState('createdKey', value); },
    get editTarget() { return state.editTarget; }, set editTarget(value: GatewayApiKey | null) { setState('editTarget', value); },
    get editName() { return state.editName; }, set editName(value: string) { setState('editName', value); },
    get editModels() { return state.editModels; }, set editModels(value: string) { setState('editModels', value); },
    get editProviders() { return state.editProviders; }, set editProviders(value: string[]) { setState('editProviders', value); },
    get editEnabled() { return state.editEnabled; }, set editEnabled(value: boolean) { setState('editEnabled', value); },
    get editBudget() { return state.editBudget; }, set editBudget(value: string) { setState('editBudget', value); },
    get editExpiresAt() { return state.editExpiresAt; }, set editExpiresAt(value: string) { setState('editExpiresAt', value); },
    get editRpm() { return state.editRpm; }, set editRpm(value: string) { setState('editRpm', value); },
    get confirmTarget() { return state.confirmTarget; }, set confirmTarget(value: GatewayApiKey | null) { setState('confirmTarget', value); },
    get confirmMode() { return state.confirmMode; }, set confirmMode(value: 'disable' | 'delete') { setState('confirmMode', value); },
    get rotateTarget() { return state.rotateTarget; }, set rotateTarget(value: GatewayApiKey | null) { setState('rotateTarget', value); },
    get rotateDialogOpen() { return state.rotateDialogOpen; }, set rotateDialogOpen(value: boolean) { setState('rotateDialogOpen', value); },
    get menuKey() { return state.menuKey; }, set menuKey(value: string | null) { setState('menuKey', value); },
    get secretDialogOpen() { return state.secretDialogOpen; }, set secretDialogOpen(value: boolean) { setState('secretDialogOpen', value); },
    get busy() { return state.busy; }, set busy(value: boolean) { setState('busy', value); },
    get detailRouteId() { return detailRouteId(); }, get detailKey() { return detailKey(); }, get visibleKeys() { return visibleKeys(); },
    get activeCount() { return activeCount(); }, get pausedCount() { return pausedCount(); }, get staleCount() { return staleCount(); }, get failingCount() { return failingCount(); },
    get recordedRequests() { return recordedRequests(); }, get monthlySpend() { return monthlySpend(); }, get limitedBudget() { return limitedBudget(); }, get unlimitedKeys() { return unlimitedKeys(); }, get expiredCount() { return expiredCount(); },
    get costValue() { return formatCostMicroUsd(state.stats?.cost.cost_reported_micro_usd ?? 0, getLocale()); }, KEY_RANGES, EMPTY_METRICS,
  };
}
