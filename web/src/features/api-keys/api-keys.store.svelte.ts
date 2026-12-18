import { apiKeyApi, authApi, providerApi, statisticsApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import { formatCostMicroUsd, type Translate } from '../../lib/format';
import { showDashboardToast } from '../../lib/dashboard-ui';
import { copyText } from '../../lib/clipboard';
import { downloadTextFile } from '../../lib/download';
import type { DashboardPageRoute } from '../../lib/navigation';
import type { GatewayApiKey, RequestStatistics } from '../../lib/types';
import type { Locale } from '../../lib/i18n';
import { isoToLocalInput, localInputToIso, microsToUsd, usdToMicros, type ApiKeyExtendedScopeInput } from '../../lib/api/api-keys';
import { modelRulesText, parseModelRules } from './scope';
import { EMPTY_METRICS, filterAndSortKeys, formatIdleLabel, isStale, KEY_RANGES, metricsFromStatistics, type KeyMetrics, type KeyRange, type KeyScopeFilter, type KeySort, type KeyStatus } from './api-keys.data';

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
    let view = $state<'table' | 'card'>('table');
    let range = $state<KeyRange>('1d');
    let scopeOpen = $state<string | null>(null);
    let guideOpen = $state(true);
    const gatewayBaseUrl = 'http://127.0.0.1:8686/v1';
    let lastLoadedRange: KeyRange | null = null;
    $effect(() => { if (!keyDialogOpen) createdKey = null; });
    $effect(() => {
      const current = range;
      if (!controller || lastLoadedRange === null || lastLoadedRange === current) { if (lastLoadedRange === null) lastLoadedRange = current; return; }
      lastLoadedRange = current;
      void load(controller.signal);
    });
    let keyDialogOpen = $state(false);
    let editDialogOpen = $state(false);
    let confirmDialogOpen = $state(false);
    let newName = $state(''); let newModels = $state(''); let newProviders = $state<string[]>([]); let newBudgetUsd = $state(''); let newExpiresAt = $state('');
    let createdKey = $state<{ name: string; key: string } | null>(null);
    let editTarget = $state<GatewayApiKey | null>(null);
    let editName = $state(''); let editModels = $state(''); let editProviders = $state<string[]>([]); let editEnabled = $state(true); let editBudgetUsd = $state(''); let editExpiresAt = $state('');
    let confirmTarget = $state<GatewayApiKey | null>(null); let confirmMode = $state<'disable' | 'delete' | 'rotate'>('disable'); let rotateTarget = $state<GatewayApiKey | null>(null);
    let busy = $state(false);
    let stepUpOpen = $state(false);
    let pendingAction: ((proof: string) => Promise<void>) | null = null;
    let pendingReject: ((error: Error) => void) | null = null;
    function stepUpCancelled(): Error { return new Error('step-up cancelled'); }
    async function withStepUp(action: (proof: string) => Promise<void>): Promise<void> {
      return await new Promise<void>((resolve, reject) => {
        pendingReject = reject;
        pendingAction = async (proof) => { try { await action(proof); resolve(); } catch (e) { reject(e); } };
        stepUpOpen = true;
      });
    }
    async function withStepUpValue<T>(action: (proof: string) => Promise<T>): Promise<T> {
      return await new Promise<T>((resolve, reject) => {
        pendingReject = reject;
        pendingAction = async (proof) => { try { resolve(await action(proof)); } catch (e) { reject(e); } };
        stepUpOpen = true;
      });
    }
    async function runAuthorized(_operation: string, proof: string): Promise<void> {
      const action = pendingAction;
      pendingAction = null;
      pendingReject = null;
      stepUpOpen = false;
      if (action) await action(proof);
    }
    function cancelStepUp() {
      const rejectNow = pendingReject;
      pendingAction = null;
      pendingReject = null;
      stepUpOpen = false;
      rejectNow?.(stepUpCancelled());
    }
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
    function statusLabel(key: GatewayApiKey): string {
      return key.enabled ? translate('Active') : translate('Paused');
    }
    function failureTone(failures: number, requests: number): 'mild' | 'strong' {
      return requests > 0 && failures / requests >= 0.05 ? 'strong' : 'mild';
    }
    function idleText(key: GatewayApiKey): string { return formatIdleLabel(key, tr); }
    async function loadMetrics(signal?: AbortSignal): Promise<void> {
      if (!keys.length) { metrics = {}; return; }
      try {
        const summaries = await apiKeyApi.apiKeySummaries(keys.map((k) => k.id), range, signal);
        const next: Record<string, KeyMetrics> = {};
        for (const row of summaries.keys) next[row.api_key_id] = metricsFromStatistics(row);
        for (const key of keys) if (!next[key.id]) next[key.id] = { ...EMPTY_METRICS, error: true };
        metrics = next;
      } catch {
        const next: Record<string, KeyMetrics> = {};
        for (const key of keys) next[key.id] = { ...EMPTY_METRICS, error: true };
        metrics = next;
      }
    }
    async function load(signal?: AbortSignal) {
      loading = true; error = '';
      try {
        const [allKeys, s, provs] = await Promise.all([apiKeyApi.allApiKeys({ range }, signal), statisticsApi.statistics(range, signal).catch(() => null), providerApi.providers().catch(() => null)]);
        keys = allKeys; nextCursor = null; stats = s;
        providerOptions = (provs ?? []).map((p) => ({ id: p.id, name: p.name }));
        await loadMetrics(signal);
      } catch (cause) { error = localizedError(cause, 'Could not load API keys.', tr); }
      finally { loading = false; }
    }
    function clearCreatedKey() { createdKey = null; }
    function setKeyDialogOpen(open: boolean) { keyDialogOpen = open; if (!open) clearCreatedKey(); }
    function openCreate() { newName = ''; newModels = ''; newProviders = []; newBudgetUsd = ''; newExpiresAt = ''; clearCreatedKey(); keyDialogOpen = true; }
    async function submitCreate(event: SubmitEvent) {
      event.preventDefault(); if (!newName.trim() || busy) return; busy = true;
      try {
        const scope: ApiKeyExtendedScopeInput = { allowed_models: parseModelRules(newModels), allowed_provider_ids: newProviders, max_cost_micro_usd: usdToMicros(newBudgetUsd), expires_at: localInputToIso(newExpiresAt) };
        const pendingName = newName.trim(); const pendingScope = scope;
        await withStepUp(async (proof) => {
          const created = await apiKeyApi.createApiKey(pendingName, pendingScope, proof);
          createdKey = { name: created.name, key: created.key };
          showDashboardToast(translate('API key created — copy it now, it is shown once')); await load();
        });
      } catch (cause) { showDashboardToast(localizedError(cause, 'Could not create API key.', tr)); } finally { busy = false; }
    }
    async function copyValue(text: string, label: string) {
      try { if (!(await copyText(text))) throw new Error('clipboard unavailable'); showDashboardToast(translate('{label} copied', { label })); }
      catch { showDashboardToast(translate('Copy failed')); }
    }
    function openEdit(key: GatewayApiKey) {
      editTarget = key; editName = key.name; editModels = modelRulesText(key.allowed_models);
      editProviders = [...(key.allowed_provider_ids ?? [])]; editEnabled = key.enabled; editBudgetUsd = microsToUsd(key.max_cost_micro_usd); editExpiresAt = isoToLocalInput(key.expires_at); editDialogOpen = true;
    }
    async function submitEdit(event: SubmitEvent) {
      event.preventDefault(); if (!editTarget || busy) return; busy = true;
      try {
        const targetId = editTarget.id;
        const payload = { name: editName.trim() || undefined, enabled: editEnabled, allowed_models: parseModelRules(editModels), allowed_provider_ids: editProviders, max_cost_micro_usd: usdToMicros(editBudgetUsd), expires_at: localInputToIso(editExpiresAt) };
        await withStepUp(async (proof) => { await apiKeyApi.updateApiKey(targetId, payload, proof); });
        editDialogOpen = false; showDashboardToast(translate('Key updated')); await load();
      } catch (cause) { showDashboardToast(localizedError(cause, 'Could not update API key.', tr)); } finally { busy = false; }
    }
    async function toggleEnabled(key: GatewayApiKey) {
      if (busy) return; busy = true;
      try { await apiKeyApi.updateApiKey(key.id, { enabled: !key.enabled }); showDashboardToast(translate('Key updated')); await load(); }
      catch (cause) { showDashboardToast(localizedError(cause, 'Action failed.', tr)); } finally { busy = false; }
    }
    function askConfirm(key: GatewayApiKey, mode: 'disable' | 'delete' | 'rotate') { confirmTarget = key; confirmMode = mode; if (mode === 'rotate') rotateTarget = key; confirmDialogOpen = true; }
    async function runRotate() {
      if (!rotateTarget || busy) return; busy = true;
      try {
        const targetId = rotateTarget.id;
        const rotated = await withStepUpValue(async (proof) => apiKeyApi.rotateApiKey(targetId, proof));
        const secret = rotated.key ?? rotated.token ?? '';
        createdKey = { name: rotated.name ?? rotateTarget.name, key: secret };
        keyDialogOpen = true;
        showDashboardToast(translate('API key rotated — copy it now, it is shown once'));
        await load();
      } catch (cause) { showDashboardToast(localizedError(cause, 'Action failed.', tr)); } finally { busy = false; }
    }
    async function exportKey(key: GatewayApiKey, format: 'csv' | 'json') {
      if (busy) return; busy = true;
      try {
        const rangeMap = { '1d': '24h', '7d': '7d', '30d': '30d' } as const;
        const result = await apiKeyApi.exportApiKeyWithStatus(key.id, format, rangeMap[range]);
        const blob = result.blob;
        if (result.truncated) showDashboardToast(translate('Export truncated — some usage rows were not included.'));
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = `api-key-${key.id}.${format}`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      } catch (cause) { showDashboardToast(localizedError(cause, 'Export failed.', tr)); } finally { busy = false; }
    }
    async function runConfirm() {
      if (!confirmTarget || busy) return; busy = true;
      try {
        if (confirmMode === 'rotate') { confirmDialogOpen = false; busy = false; await runRotate(); return; }
        if (confirmMode === 'delete') { const delId = confirmTarget.id; await withStepUp(async (proof) => { await apiKeyApi.deleteApiKey(delId, proof); }); if (detailKey?.id === confirmTarget.id) onNavigate('api-keys'); if (inspectorKeyId === confirmTarget.id) inspectorKeyId = null; showDashboardToast(translate('Deleted "{name}"', { name: confirmTarget.name })); }
        else { await apiKeyApi.updateApiKey(confirmTarget.id, { enabled: false }); showDashboardToast(translate('Disabled "{name}"', { name: confirmTarget.name })); }
        confirmDialogOpen = false; await load();
      } catch (cause) { showDashboardToast(localizedError(cause, 'Action failed.', tr)); } finally { busy = false; }
    }
    function csvCell(value: string): string {
      const trimmed = value.replace(/^[ \t]+/, '');
      const first = trimmed.charAt(0);
      const guarded = (first === '=' || first === '+' || first === '-' || first === '@' || first === '|' || first === '%' || first === '\t' || first === '\r')
        ? `'${value}` : value;
      return /[",\n\r]/.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
    }
    function exportKeys() {
      const rows = [['name', 'id', 'enabled', 'created_at', 'last_used_at', 'scope']];
      for (const k of keys) rows.push([k.name, k.id, String(k.enabled), k.created_at, k.last_used_at ?? '', (k.allowed_models ?? []).join('|')]);
      downloadTextFile('exoroute-api-keys.csv', rows.map((r) => r.map((c) => csvCell(String(c))).join(',')).join('\n'), 'text/csv');
      showDashboardToast(translate('Exported API keys CSV'));
    }
  function mount() { controller = new AbortController(); void load(controller.signal); return () => dispose(); }
  function dispose() { controller?.abort(); clearCreatedKey(); const rejectNow = pendingReject; pendingAction = null; pendingReject = null; stepUpOpen = false; rejectNow?.(stepUpCancelled()); }
  return { mount, dispose, load, loadMetrics, clearCreatedKey, setKeyDialogOpen, runAuthorized, cancelStepUp, get stepUpOpen() { return stepUpOpen; }, set stepUpOpen(value: typeof stepUpOpen) { stepUpOpen = value; }, openCreate, submitCreate, copyValue, openEdit, submitEdit, toggleEnabled, askConfirm, runConfirm, runRotate, exportKeys, exportKey, statusLabel, failureTone, idleText, get keys() { return keys; }, set keys(value: typeof keys) { keys = value; }, get nextCursor() { return nextCursor; }, set nextCursor(value: typeof nextCursor) { nextCursor = value; }, get stats() { return stats; }, set stats(value: typeof stats) { stats = value; }, get providerOptions() { return providerOptions; }, set providerOptions(value: typeof providerOptions) { providerOptions = value; }, get metrics() { return metrics; }, set metrics(value: typeof metrics) { metrics = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get error() { return error; }, set error(value: typeof error) { error = value; }, get searchQuery() { return searchQuery; }, set searchQuery(value: typeof searchQuery) { searchQuery = value; }, get statusFilter() { return statusFilter; }, set statusFilter(value: typeof statusFilter) { statusFilter = value; }, get scopeFilter() { return scopeFilter; }, set scopeFilter(value: typeof scopeFilter) { scopeFilter = value; }, get sortBy() { return sortBy; }, set sortBy(value: typeof sortBy) { sortBy = value; }, get view() { return view; }, set view(value: typeof view) { view = value; }, get range() { return range; }, set range(value: typeof range) { range = value; }, get scopeOpen() { return scopeOpen; }, set scopeOpen(value: typeof scopeOpen) { scopeOpen = value; }, get guideOpen() { return guideOpen; }, set guideOpen(value: typeof guideOpen) { guideOpen = value; }, gatewayBaseUrl, get keyDialogOpen() { return keyDialogOpen; }, set keyDialogOpen(value: typeof keyDialogOpen) { keyDialogOpen = value; }, get editDialogOpen() { return editDialogOpen; }, set editDialogOpen(value: typeof editDialogOpen) { editDialogOpen = value; }, get confirmDialogOpen() { return confirmDialogOpen; }, set confirmDialogOpen(value: typeof confirmDialogOpen) { confirmDialogOpen = value; }, get newName() { return newName; }, set newName(value: typeof newName) { newName = value; }, get newModels() { return newModels; }, set newModels(value: typeof newModels) { newModels = value; }, get newProviders() { return newProviders; }, set newProviders(value: typeof newProviders) { newProviders = value; }, get newBudgetUsd() { return newBudgetUsd; }, set newBudgetUsd(value: typeof newBudgetUsd) { newBudgetUsd = value; }, get newExpiresAt() { return newExpiresAt; }, set newExpiresAt(value: typeof newExpiresAt) { newExpiresAt = value; }, get createdKey() { return createdKey; }, set createdKey(value: typeof createdKey) { createdKey = value; }, get editTarget() { return editTarget; }, set editTarget(value: typeof editTarget) { editTarget = value; }, get editName() { return editName; }, set editName(value: typeof editName) { editName = value; }, get editModels() { return editModels; }, set editModels(value: typeof editModels) { editModels = value; }, get editProviders() { return editProviders; }, set editProviders(value: typeof editProviders) { editProviders = value; }, get editEnabled() { return editEnabled; }, set editEnabled(value: typeof editEnabled) { editEnabled = value; }, get editBudgetUsd() { return editBudgetUsd; }, set editBudgetUsd(value: typeof editBudgetUsd) { editBudgetUsd = value; }, get editExpiresAt() { return editExpiresAt; }, set editExpiresAt(value: typeof editExpiresAt) { editExpiresAt = value; }, get rotateTarget() { return rotateTarget; }, set rotateTarget(value: typeof rotateTarget) { rotateTarget = value; }, get confirmTarget() { return confirmTarget; }, set confirmTarget(value: typeof confirmTarget) { confirmTarget = value; }, get confirmMode() { return confirmMode; }, set confirmMode(value: typeof confirmMode) { confirmMode = value; }, get busy() { return busy; }, set busy(value: typeof busy) { busy = value; }, get inspectorKeyId() { return inspectorKeyId; }, set inspectorKeyId(value: typeof inspectorKeyId) { inspectorKeyId = value; }, get detailRouteId() { return detailRouteId; }, get detailKey() { return detailKey; }, get inspectorKey() { return inspectorKey; }, get visibleKeys() { return visibleKeys; }, get activeCount() { return activeCount; }, get pausedCount() { return pausedCount; }, get staleCount() { return staleCount; }, get failingCount() { return failingCount; }, get totalTokens() { return totalTokens; }, get costValue() { return costValue; }, KEY_RANGES, EMPTY_METRICS };
}

export type ApiKeysStore = ReturnType<typeof createApiKeysStore>;
