import { apiKeyApi, providerApi, statisticsApi } from '../../lib/api';
import { isoToLocalInput, localInputToIso, microsToUsd, usdToMicros, type ApiKeyExportFormat, type ApiKeyExportRange } from '../../lib/api/api-keys';
import { localizedError } from '../../lib/errors';
import { formatCostMicroUsd, type Translate } from '../../lib/format';
import { showDashboardToast } from '../../lib/dashboard-ui';
import { copyText } from '../../lib/clipboard';
import { downloadBlobFile } from '../../lib/download';
import type { DashboardPageRoute } from '../../lib/navigation';
import type { GatewayApiKey, RequestStatistics } from '../../lib/types';
import type { Locale } from '../../lib/i18n';
import { modelRulesText, parseModelRules } from './scope';
import { EMPTY_METRICS, filterAndSortKeys, formatIdleLabel, isExpired, isStale, KEY_RANGES, type KeyMetrics, type KeyRange, type KeyScopeFilter, type KeySort, type KeyStatus } from './api-keys.data';

export function createApiKeysStore(getTr: () => Translate, getLocale: () => Locale, getPage: () => DashboardPageRoute, onNavigate: (page: DashboardPageRoute) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const locale: Locale = getLocale();
  const page = (): DashboardPageRoute => getPage();
    let keys = $state<GatewayApiKey[]>([]);
    let nextCursor = $state<string | null>(null);
    let stats = $state<RequestStatistics | null>(null);
    let providerOptions = $state<{ id: string; name: string }[]>([]);
    let metrics = $state<Record<string, KeyMetrics>>({});
    let loading = $state(true);
    let error = $state('');
    let searchQuery = $state('');
    let statusFilter = $state<KeyStatus | 'all'>('all');
    let scopeFilter = $state<KeyScopeFilter>('all');
    let sortBy = $state<KeySort>('traffic');
    let range = $state<KeyRange>('1d');
    let scopeOpen = $state<string | null>(null);
    let guideOpen = $state(true);
    const gatewayBaseUrl = 'http://127.0.0.1:8686/v1';
    let keyDialogOpen = $state(false);
    let editDialogOpen = $state(false);
    let confirmDialogOpen = $state(false);
    let newName = $state(''); let newModels = $state(''); let newProviders = $state<string[]>([]);
    let newBudget = $state(''); let newExpiresAt = $state(''); let newRpm = $state('');
    let createdKey = $state<{ name: string; key: string } | null>(null);
    let editTarget = $state<GatewayApiKey | null>(null);
    let editName = $state(''); let editModels = $state(''); let editProviders = $state<string[]>([]); let editEnabled = $state(true);
    let editBudget = $state(''); let editExpiresAt = $state(''); let editRpm = $state('');
    let confirmTarget = $state<GatewayApiKey | null>(null); let confirmMode = $state<'disable' | 'delete'>('disable');
    let rotateTarget = $state<GatewayApiKey | null>(null); let rotateDialogOpen = $state(false);
    let menuKey = $state<string | null>(null);
    let secretDialogOpen = $state(false);
    let busy = $state(false);
    let inspectorKeyId = $state<string | null>(null);
    let controller: AbortController | null = null;
    const detailRouteId = $derived(page().startsWith('api-key-detail:') ? page().slice('api-key-detail:'.length) : null);
    const detailKey = $derived(detailRouteId ? keys.find((key) => key.id === detailRouteId) ?? null : null);
    const inspectorKey = $derived(inspectorKeyId ? keys.find((key) => key.id === inspectorKeyId) ?? null : null);
    const visibleKeys = $derived(filterAndSortKeys(keys, { query: searchQuery, status: statusFilter, scope: scopeFilter, sort: sortBy }, metrics));
    const activeCount = $derived(keys.filter((k) => k.enabled).length);
    const pausedCount = $derived(keys.filter((k) => !k.enabled).length);
    const staleCount = $derived(keys.filter((k) => isStale(k)).length);
    const failingCount = $derived(keys.filter((k) => (metrics[k.id]?.failures ?? 0) > 0).length);
    const totalTokens = $derived(stats ? stats.input_tokens + stats.output_tokens + stats.cached_tokens : 0);
    const costValue = $derived(stats ? formatCostMicroUsd(stats.cost.cost_reported_micro_usd) : '—');
    const recordedRequests = $derived(keys.reduce((sum, key) => sum + (metrics[key.id]?.requests ?? key.request_count ?? 0), 0));
    const monthlySpend = $derived(keys.reduce((sum, key) => sum + (key.spent_cost_micro_usd ?? 0), 0));
    const limitedBudget = $derived(keys.reduce((sum, key) => sum + (key.max_cost_micro_usd ?? 0), 0));
    const unlimitedKeys = $derived(keys.filter((key) => key.max_cost_micro_usd == null).length);
    const expiredCount = $derived(keys.filter((key) => isExpired(key)).length);
    function statusLabel(key: GatewayApiKey): string {
      if (isExpired(key)) return translate('Expired');
      return key.enabled ? translate('Active') : translate('Paused');
    }
    function failureTone(failures: number, requests: number): 'mild' | 'strong' {
      return requests > 0 && failures / requests >= 0.05 ? 'strong' : 'mild';
    }
    function idleText(key: GatewayApiKey): string { return formatIdleLabel(key, tr); }
    function clearFilters(): void {
      searchQuery = '';
      statusFilter = 'all';
      scopeFilter = 'all';
    }
    async function loadMetrics(signal?: AbortSignal): Promise<void> {
      const ids = keys.map((key) => key.id);
      if (!ids.length) { metrics = {}; return; }
      try {
        const summaries = await apiKeyApi.apiKeySummaries(ids, range as RequestStatistics['range'], signal);
        if (signal?.aborted) return;
        const next: Record<string, KeyMetrics> = {};
        for (const key of keys) {
          const summary = summaries.keys.find((row) => row.api_key_id === key.id);
          if (!summary) { next[key.id] = { ...EMPTY_METRICS, error: true }; continue; }
          next[key.id] = {
            requests: summary.total_requests,
            tokens: summary.input_tokens + summary.output_tokens + summary.cached_tokens,
            failures: summary.failures,
            successRate: summary.success_rate,
            loaded: true,
            error: false,
          };
        }
        metrics = next;
      } catch {
        if (signal?.aborted) return;
        const next: Record<string, KeyMetrics> = {};
        for (const key of keys) next[key.id] = { ...EMPTY_METRICS, error: true };
        metrics = next;
      }
    }
    async function load(signal?: AbortSignal) {
      loading = true; error = '';
      try {
        const [page, s, provs] = await Promise.all([
          apiKeyApi.apiKeys({ range }, signal),
          statisticsApi.statistics(range, signal).catch(() => null),
          providerApi.providers().catch(() => null),
        ]);
        keys = page.api_keys; nextCursor = page.next_cursor ?? null; stats = s;
        providerOptions = (provs ?? []).map((p) => ({ id: p.id, name: p.name }));
        await loadMetrics(signal);
      } catch (cause) {
        if (signal?.aborted) return;
        error = localizedError(cause, 'Could not load API keys.', tr);
      }
      finally { loading = false; }
    }
    async function changeRange(next: KeyRange): Promise<void> {
      if (next === range) return;
      range = next;
      controller?.abort();
      controller = new AbortController();
      await load(controller.signal);
    }
    function openCreate() { newName = ''; newModels = ''; newProviders = []; newBudget = ''; newExpiresAt = ''; newRpm = ''; createdKey = null; keyDialogOpen = true; }
    function createScopePayload() {
      const scope: { allowed_models: string[]; allowed_provider_ids: string[]; max_cost_micro_usd?: number | null; expires_at?: string | null; rpm?: number | null } = {
        allowed_models: parseModelRules(newModels),
        allowed_provider_ids: newProviders,
      };
      if (newBudget.trim()) scope.max_cost_micro_usd = usdToMicros(newBudget);
      if (newExpiresAt.trim()) scope.expires_at = localInputToIso(newExpiresAt);
      if (newRpm.trim()) scope.rpm = Number(newRpm);
      return scope;
    }
    async function submitCreate(event: SubmitEvent) {
      event.preventDefault(); if (!newName.trim() || busy) return; busy = true;
      try {
        const created = await apiKeyApi.createApiKey(newName.trim(), createScopePayload());
        createdKey = { name: created.name, key: created.key };
        keyDialogOpen = false;
        secretDialogOpen = true;
        showDashboardToast(translate('API key created — copy it now, it is shown once')); await load();
      } catch (cause) { showDashboardToast(localizedError(cause, 'Could not create API key.', tr)); } finally { busy = false; }
    }
    async function copyValue(text: string, label: string) {
      try { if (!(await copyText(text))) throw new Error('clipboard unavailable'); showDashboardToast(translate('{label} copied', { label })); }
      catch { showDashboardToast(translate('Copy failed')); }
    }
    function openEdit(key: GatewayApiKey) {
      editTarget = key; editName = key.name; editModels = modelRulesText(key.allowed_models);
      editProviders = [...(key.allowed_provider_ids ?? [])]; editEnabled = key.enabled;
      editBudget = microsToUsd(key.max_cost_micro_usd);
      editExpiresAt = isoToLocalInput(key.expires_at);
      editRpm = key.rpm == null ? '' : String(key.rpm);
      editDialogOpen = true;
    }
    async function submitEdit(event: SubmitEvent) {
      event.preventDefault(); if (!editTarget || busy) return; busy = true;
      try {
        const budget = editBudget.trim() ? usdToMicros(editBudget) : null;
        const expires = editExpiresAt.trim() ? localInputToIso(editExpiresAt) : null;
        await apiKeyApi.updateApiKey(editTarget.id, {
          name: editName.trim() || undefined,
          enabled: editEnabled,
          allowed_models: parseModelRules(editModels),
          allowed_provider_ids: editProviders,
          max_cost_micro_usd: budget,
          expires_at: expires,
          rpm: editRpm.trim() ? Number(editRpm) : null,
        });
        editDialogOpen = false; showDashboardToast(translate('Key updated')); await load();
      } catch (cause) { showDashboardToast(localizedError(cause, 'Could not update API key.', tr)); } finally { busy = false; }
    }
    async function toggleEnabled(key: GatewayApiKey) {
      if (busy) return; busy = true;
      try { await apiKeyApi.updateApiKey(key.id, { enabled: !key.enabled }); showDashboardToast(translate('Key updated')); await load(); }
      catch (cause) { showDashboardToast(localizedError(cause, 'Action failed.', tr)); } finally { busy = false; }
    }
    function askConfirm(key: GatewayApiKey, mode: 'disable' | 'delete') { confirmTarget = key; confirmMode = mode; confirmDialogOpen = true; }
    async function runConfirm() {
      if (!confirmTarget || busy) return; busy = true;
      try {
        if (confirmMode === 'delete') { await apiKeyApi.deleteApiKey(confirmTarget.id); if (detailKey?.id === confirmTarget.id) onNavigate('api-keys'); if (inspectorKeyId === confirmTarget.id) inspectorKeyId = null; showDashboardToast(translate('Deleted "{name}"', { name: confirmTarget.name })); }
        else { await apiKeyApi.updateApiKey(confirmTarget.id, { enabled: false }); showDashboardToast(translate('Disabled "{name}"', { name: confirmTarget.name })); }
        confirmDialogOpen = false; await load();
      } catch (cause) { showDashboardToast(localizedError(cause, 'Action failed.', tr)); } finally { busy = false; }
    }
    function openRotate(key: GatewayApiKey) { rotateTarget = key; rotateDialogOpen = true; }
    function toggleMenu(id: string) { menuKey = menuKey === id ? null : id; }
    function closeMenu() { menuKey = null; }
    function closeSecret() { secretDialogOpen = false; createdKey = null; }
    async function runRotate() {
      if (!rotateTarget || busy) return;
      busy = true;
      try {
        const rotated = await apiKeyApi.rotateApiKey(rotateTarget.id);
        createdKey = { name: rotated.name || rotateTarget.name, key: rotated.key };
        rotateDialogOpen = false;
        createdKey = { name: rotated.name || rotateTarget.name, key: rotated.key };
        secretDialogOpen = true;
      } catch (cause) {
        showDashboardToast(localizedError(cause, 'Could not rotate the API key. The previous key may no longer work — check the key list.', tr));
      } finally { busy = false; }
    }
    async function exportKey(key: GatewayApiKey, format: ApiKeyExportFormat): Promise<void> {
      const exportRange: Record<KeyRange, ApiKeyExportRange> = { '1d': '24h', '7d': '7d', '30d': '30d' };
      try {
        const blob = await apiKeyApi.exportApiKey(key.id, format, exportRange[range]);
        downloadBlobFile(`exoroute-${key.name}-${exportRange[range]}.${format}`, blob);
      } catch (cause) {
        showDashboardToast(localizedError(cause, 'Export failed.', tr));
      }
    }
  function mount() { controller = new AbortController(); void load(controller.signal); return () => dispose(); }
  function dispose() { controller?.abort(); }
  return { mount, dispose, load, loadMetrics, openCreate, toggleMenu, closeMenu, closeSecret, submitCreate, copyValue, openEdit, submitEdit, toggleEnabled, askConfirm, runConfirm, changeRange, openRotate, runRotate, exportKey, statusLabel, failureTone, idleText, clearFilters, isExpired, get keys() { return keys; }, set keys(value: typeof keys) { keys = value; }, get nextCursor() { return nextCursor; }, set nextCursor(value: typeof nextCursor) { nextCursor = value; }, get stats() { return stats; }, set stats(value: typeof stats) { stats = value; }, get providerOptions() { return providerOptions; }, set providerOptions(value: typeof providerOptions) { providerOptions = value; }, get metrics() { return metrics; }, set metrics(value: typeof metrics) { metrics = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get error() { return error; }, set error(value: typeof error) { error = value; }, get searchQuery() { return searchQuery; }, set searchQuery(value: typeof searchQuery) { searchQuery = value; }, get statusFilter() { return statusFilter; }, set statusFilter(value: typeof statusFilter) { statusFilter = value; }, get scopeFilter() { return scopeFilter; }, set scopeFilter(value: typeof scopeFilter) { scopeFilter = value; }, get sortBy() { return sortBy; }, set sortBy(value: typeof sortBy) { sortBy = value; }, get range() { return range; }, set range(value: typeof range) { range = value; }, get scopeOpen() { return scopeOpen; }, set scopeOpen(value: typeof scopeOpen) { scopeOpen = value; }, get guideOpen() { return guideOpen; }, set guideOpen(value: typeof guideOpen) { guideOpen = value; }, gatewayBaseUrl, get keyDialogOpen() { return keyDialogOpen; }, set keyDialogOpen(value: typeof keyDialogOpen) { keyDialogOpen = value; }, get editDialogOpen() { return editDialogOpen; }, set editDialogOpen(value: typeof editDialogOpen) { editDialogOpen = value; }, get confirmDialogOpen() { return confirmDialogOpen; }, set confirmDialogOpen(value: typeof confirmDialogOpen) { confirmDialogOpen = value; }, get newName() { return newName; }, set newName(value: typeof newName) { newName = value; }, get newModels() { return newModels; }, set newModels(value: typeof newModels) { newModels = value; }, get newProviders() { return newProviders; }, set newProviders(value: typeof newProviders) { newProviders = value; }, get newBudget() { return newBudget; }, set newBudget(value: typeof newBudget) { newBudget = value; }, get newRpm() { return newRpm; }, set newRpm(value: typeof newRpm) { newRpm = value; }, get newExpiresAt() { return newExpiresAt; }, set newExpiresAt(value: typeof newExpiresAt) { newExpiresAt = value; }, get createdKey() { return createdKey; }, set createdKey(value: typeof createdKey) { createdKey = value; }, get editTarget() { return editTarget; }, set editTarget(value: typeof editTarget) { editTarget = value; }, get editName() { return editName; }, set editName(value: typeof editName) { editName = value; }, get editModels() { return editModels; }, set editModels(value: typeof editModels) { editModels = value; }, get editProviders() { return editProviders; }, set editProviders(value: typeof editProviders) { editProviders = value; }, get editEnabled() { return editEnabled; }, set editEnabled(value: typeof editEnabled) { editEnabled = value; }, get editBudget() { return editBudget; }, set editBudget(value: typeof editBudget) { editBudget = value; }, get editRpm() { return editRpm; }, set editRpm(value: typeof editRpm) { editRpm = value; }, get editExpiresAt() { return editExpiresAt; }, set editExpiresAt(value: typeof editExpiresAt) { editExpiresAt = value; }, get rotateTarget() { return rotateTarget; }, set rotateTarget(value: typeof rotateTarget) { rotateTarget = value; }, get rotateDialogOpen() { return rotateDialogOpen; }, set rotateDialogOpen(value: typeof rotateDialogOpen) { rotateDialogOpen = value; }, get menuKey() { return menuKey; }, set menuKey(value: typeof menuKey) { menuKey = value; }, get secretDialogOpen() { return secretDialogOpen; }, set secretDialogOpen(value: typeof secretDialogOpen) { secretDialogOpen = value; }, get confirmTarget() { return confirmTarget; }, set confirmTarget(value: typeof confirmTarget) { confirmTarget = value; }, get confirmMode() { return confirmMode; }, set confirmMode(value: typeof confirmMode) { confirmMode = value; }, get busy() { return busy; }, set busy(value: typeof busy) { busy = value; }, get inspectorKeyId() { return inspectorKeyId; }, set inspectorKeyId(value: typeof inspectorKeyId) { inspectorKeyId = value; }, get detailRouteId() { return detailRouteId; }, get detailKey() { return detailKey; }, get inspectorKey() { return inspectorKey; }, get visibleKeys() { return visibleKeys; }, get activeCount() { return activeCount; }, get pausedCount() { return pausedCount; }, get staleCount() { return staleCount; }, get failingCount() { return failingCount; }, get totalTokens() { return totalTokens; }, get costValue() { return costValue; }, get recordedRequests() { return recordedRequests; }, get monthlySpend() { return monthlySpend; }, get limitedBudget() { return limitedBudget; }, get unlimitedKeys() { return unlimitedKeys; }, get expiredCount() { return expiredCount; }, KEY_RANGES, EMPTY_METRICS };
}

export type ApiKeysStore = ReturnType<typeof createApiKeysStore>;
