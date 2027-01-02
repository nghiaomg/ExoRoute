import { createMemo } from 'solid-js';
import { createMutable } from 'solid-js/store';
import { COMBO_STRATEGIES, DEFAULT_ACCEPTED_PROTOCOLS, WEIGHT_DEFAULT, comboApi, modelTestApi, requestApi } from '../../lib/api';
import { copyText } from '../../lib/browser/clipboard';
import { showDashboardToast } from '../../lib/ui/dashboard-ui';
import type { Translate } from '../../lib/format';
import type { ComboProtocol, ComboProviderOption, GatewayCombo, Protocol } from '../../lib/types';
import { duplicatePayload, filteredCombos as filteredCombosFor, flippedCombos, strategyLabel as strategyLabelFor, targetLabel as targetLabelFor } from './combos.catalog';
import { buildComboTargets, nextTargetAfterSelection, reorderTargets, targetsFromCombo } from './combos.targets';
import { MAX_COMBO_TARGETS } from './combo.types';

export type TargetKind = '' | 'provider' | 'combo';
export interface TargetDraft {
  key: number;
  kind: TargetKind;
  providerId: string;
  model: string;
  comboId: string;
  enabled: boolean;
  weight: number;
  priority?: number;
  protocol?: import('../../lib/types').ComboTarget['protocol'];
}
export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';

export function createCombosStore(getTr: () => Translate, onConnectionChange: (state: ConnectionState) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const state = createMutable({
    combos: [] as GatewayCombo[],
    providerOptions: [] as ComboProviderOption[],
    loading: true,
    errorMessage: '',
    search: '',
    strategyFilter: 'all',
    statusFilter: 'all',
    comboDialogOpen: false,
    editingCombo: null as GatewayCombo | null,
    cfName: '',
    cfStrategy: 'priority',
    cfRetryUntilSuccess: false,
    cfQuotaReserve: '',
    cfQuotaAvoid: '',
    cfQuotaPreferReset: false,
    cfAcceptedProtocols: [...DEFAULT_ACCEPTED_PROTOCOLS] as ComboProtocol[],
    cfDescription: '',
    cfEnabled: true,
    cfTargets: [] as TargetDraft[],
    nextTargetKey: 1,
    cfBusy: false,
    cfError: '',
    cfSnapshot: '',
    testingKey: null as number | null,
    deleteDialogOpen: false,
    deleteTarget: null as GatewayCombo | null,
    deleteBusy: false,
    duplicateBusy: false,
    togglingIds: [] as string[],
    dragKey: null as number | null,
    dragArmedKey: null as number | null,
  });
  let generation = 0;

  function quotaRules() {
    const percent = (value: string) => (value.trim() ? Number(value) : null);
    return {
      quota_reserve_percent: percent(state.cfQuotaReserve),
      quota_avoid_percent: percent(state.cfQuotaAvoid),
      quota_prefer_reset: state.cfQuotaPreferReset,
    };
  }

  function comboFormSnapshot(): string {
    return JSON.stringify({
      name: state.cfName.trim(),
      strategy: state.cfStrategy,
      description: state.cfDescription.trim(),
      enabled: state.cfEnabled,
      retry: state.cfRetryUntilSuccess,
      quota: quotaRules(),
      targets: state.cfTargets.map(({ kind, providerId, model, comboId, enabled, weight, priority }) => ({ kind, providerId, model, comboId, enabled, weight, priority })),
    });
  }

  const cfDirty = createMemo(() => comboFormSnapshot() !== state.cfSnapshot);
  const strategyItems = createMemo(() => [
    ...COMBO_STRATEGIES.map((strategy) => ({ label: translate(strategy.label), value: strategy.value as string })),
    { label: translate('Round robin'), value: 'round_robin' },
  ]);
  const strategyHint = createMemo(() => {
    if (state.cfStrategy === 'weighted') return translate('Weighted routing picks targets in proportion to their weight.');
    if (state.cfStrategy === 'lowest_cost') return translate('Lowest Cost sends each request to the cheapest healthy target.');
    if (state.cfStrategy === 'lowest_latency') return translate('Lowest Latency sends each request to the fastest healthy target.');
    if (state.cfStrategy === 'highest_quota') return translate('Highest Quota sends each request to the provider with the most quota left. Targets without a recent usage reading keep their order after the others.');
    if (state.cfStrategy === 'round_robin') return translate('Round robin cycles through healthy targets in order.');
    return translate('Priority tries targets from top to bottom and moves on when one fails.');
  });
  const providerNameById = createMemo(() => new Map(state.providerOptions.map((provider) => [provider.id, provider.name])));
  const nestableCombos = createMemo(() => state.combos.filter((combo) => combo.id !== state.editingCombo?.id));
  const filteredCombos = createMemo(() => filteredCombosFor(state.combos, state.search, state.strategyFilter, state.statusFilter, providerNameById()));
  const enabledCombos = createMemo(() => state.combos.filter((combo) => combo.enabled !== false).length);

  function strategyLabel(strategy: string): string {
    return strategyItems().find((item) => item.value === strategy)?.label ?? strategyLabelFor(strategy);
  }

  async function load(): Promise<void> {
    const current = ++generation;
    state.loading = true;
    state.errorMessage = '';
    onConnectionChange('loading');
    try {
      const [comboRows, options] = await Promise.all([comboApi.combos(), loadAllProviderOptions()]);
      if (current !== generation) return;
      state.combos = comboRows;
      state.providerOptions = options;
      onConnectionChange('loaded');
    } catch (error) {
      if (current !== generation) return;
      state.errorMessage = error instanceof Error ? error.message : translate('Could not load combos.');
      onConnectionChange('error');
    } finally {
      if (current === generation) state.loading = false;
    }
  }

  async function loadAllProviderOptions(): Promise<ComboProviderOption[]> {
    const all: ComboProviderOption[] = [];
    let cursor: string | undefined;
    for (let pageIndex = 0; pageIndex < 20; pageIndex += 1) {
      const page = await comboApi.comboProviderOptions(cursor);
      all.push(...page.providers);
      if (!page.next_cursor) break;
      cursor = page.next_cursor;
    }
    return all;
  }

  function targetHasInput(target: TargetDraft): boolean {
    return Boolean(target.providerId.trim() || target.model.trim() || target.comboId.trim());
  }

  function openComboDialog(combo: GatewayCombo | null): void {
    state.editingCombo = combo;
    state.cfError = '';
    state.nextTargetKey = 1;
    if (combo) {
      state.cfName = combo.name;
      state.cfStrategy = combo.strategy;
      state.cfRetryUntilSuccess = combo.retry_until_success === true;
      state.cfQuotaReserve = combo.quota_reserve_percent?.toString() ?? '';
      state.cfQuotaAvoid = combo.quota_avoid_percent?.toString() ?? '';
      state.cfQuotaPreferReset = combo.quota_prefer_reset === true;
      state.cfAcceptedProtocols = [...combo.accepted_protocols];
      state.cfDescription = combo.description ?? '';
      state.cfEnabled = combo.enabled !== false;
      state.cfTargets = targetsFromCombo(combo.targets, () => state.nextTargetKey++).filter(targetHasInput);
    } else {
      state.cfName = '';
      state.cfStrategy = 'priority';
      state.cfRetryUntilSuccess = false;
      state.cfQuotaReserve = '';
      state.cfQuotaAvoid = '';
      state.cfQuotaPreferReset = false;
      state.cfAcceptedProtocols = [...DEFAULT_ACCEPTED_PROTOCOLS];
      state.cfDescription = '';
      state.cfEnabled = true;
      state.cfTargets = [];
    }
    state.cfSnapshot = comboFormSnapshot();
    state.comboDialogOpen = true;
  }

  function closeComboDialog(): void {
    state.comboDialogOpen = false;
    state.cfError = '';
    state.cfBusy = false;
    state.cfSnapshot = comboFormSnapshot();
  }

  function newTargetDraft(): TargetDraft {
    return { key: state.nextTargetKey++, kind: '', providerId: '', model: '', comboId: '', enabled: true, weight: WEIGHT_DEFAULT };
  }

  function applyTargetSelection(key: number, kind: 'provider' | 'combo', providerId: string, comboId: string): void {
    state.cfTargets = nextTargetAfterSelection(state.cfTargets, key, kind, providerId, comboId);
  }

  function addTarget(): void {
    if (state.cfTargets.length >= MAX_COMBO_TARGETS) return;
    const priority = Math.min(4_294_967_295, Math.max(0, ...state.cfTargets.map((target, index) => target.priority ?? index + 1)) + 1);
    state.cfTargets = [...state.cfTargets, { ...newTargetDraft(), priority }];
  }

  function removeTarget(index: number): void {
    state.cfTargets = state.cfTargets.filter((_, targetIndex) => targetIndex !== index);
  }

  function reorderTarget(from: number, to: number): void {
    if (from === to || to < 0 || to >= state.cfTargets.length) return;
    state.cfTargets = reorderTargets(state.cfTargets, from, to).map((target, index) => ({ ...target, priority: index + 1 }));
  }

  function moveTarget(index: number, direction: -1 | 1): void { reorderTarget(index, index + direction); }

  function handleDragStart(event: DragEvent, key: number): void {
    if (state.dragArmedKey !== key) { event.preventDefault(); return; }
    state.dragArmedKey = null;
    state.dragKey = key;
    if (event.dataTransfer) {
      event.dataTransfer.setData('text/plain', String(key));
      event.dataTransfer.effectAllowed = 'move';
    }
  }

  function handleDragOver(event: DragEvent, index: number): void {
    if (state.dragKey === null) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const from = state.cfTargets.findIndex((target) => target.key === state.dragKey);
    if (from >= 0 && from !== index) reorderTarget(from, index);
  }

  function handleDragEnd(): void { state.dragKey = null; state.dragArmedKey = null; }

  function handleDragKeydown(event: KeyboardEvent, index: number): void {
    const direction = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (direction !== 0) { event.preventDefault(); moveTarget(index, direction as -1 | 1); }
  }

  async function saveCombo(): Promise<void> {
    const name = state.cfName.trim();
    if (!name || state.cfBusy) return;
    if (state.cfTargets.some((target) => !((target.kind === 'provider' && target.providerId && target.model.trim()) || (target.kind === 'combo' && target.comboId)))) {
      state.cfError = translate('Add at least one target with a provider and model, or a nested combo.');
      return;
    }
    if (!state.cfAcceptedProtocols.length) { state.cfError = translate('Choose at least one client protocol.'); return; }
    const targets = buildComboTargets(state.cfTargets, state.cfStrategy);
    if (!targets.length) { state.cfError = translate('Add at least one target with a provider and model, or a nested combo.'); return; }
    state.cfBusy = true;
    state.cfError = '';
    try {
      const editing = state.editingCombo;
      if (editing) {
        await comboApi.updateCombo(editing.id, { name, strategy: state.cfStrategy, retry_until_success: state.cfRetryUntilSuccess, ...quotaRules(), enabled: state.cfEnabled, description: state.cfDescription.trim(), accepted_protocols: state.cfAcceptedProtocols, expected_updated_at: editing.updated_at, targets });
        showDashboardToast(translate('Combo "{name}" updated', { name }));
      } else {
        await comboApi.createCombo({ name, strategy: state.cfStrategy, retry_until_success: state.cfRetryUntilSuccess, ...quotaRules(), accepted_protocols: state.cfAcceptedProtocols, enabled: state.cfEnabled, description: state.cfDescription.trim(), targets });
        showDashboardToast(translate('Combo "{name}" created', { name }));
      }
      closeComboDialog();
      await load();
    } catch (error) {
      state.cfError = error instanceof Error ? error.message : translate('Could not save combo.');
    } finally {
      state.cfBusy = false;
    }
  }

  async function toggleCombo(combo: GatewayCombo): Promise<void> {
    if (state.togglingIds.includes(combo.id)) return;
    state.togglingIds = [...state.togglingIds, combo.id];
    const next = !(combo.enabled !== false);
    state.combos = flippedCombos(state.combos, combo, next);
    try {
      const result = await comboApi.setComboEnabled(combo.id, next, combo.updated_at);
      state.combos = state.combos.map((item) => item.id === combo.id ? { ...item, updated_at: result.updated_at } : item);
      showDashboardToast(next ? translate('{combo} enabled', { combo: combo.name }) : translate('{combo} disabled', { combo: combo.name }));
    } catch (error) {
      state.combos = flippedCombos(state.combos, combo, !next);
      showDashboardToast(error instanceof Error ? error.message : translate('Update failed'));
    } finally {
      state.togglingIds = state.togglingIds.filter((id) => id !== combo.id);
    }
  }

  async function copyComboId(combo: GatewayCombo): Promise<void> {
    try {
      if (!(await copyText(combo.name))) throw new Error('clipboard unavailable');
      showDashboardToast(translate('Copied "{name}"', { name: combo.name }));
    } catch { showDashboardToast(translate('Copy failed')); }
  }

  async function duplicateCombo(combo: GatewayCombo): Promise<void> {
    if (state.duplicateBusy) return;
    state.duplicateBusy = true;
    const payload = duplicatePayload(combo, state.combos);
    try {
      await comboApi.createCombo(payload);
      showDashboardToast(translate('Duplicated as "{name}"', { name: payload.name }));
      await load();
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not duplicate combo'));
    } finally { state.duplicateBusy = false; }
  }

  function openDelete(combo: GatewayCombo): void { state.deleteTarget = combo; state.deleteDialogOpen = true; }

  async function confirmDelete(): Promise<void> {
    const target = state.deleteTarget;
    if (!target || state.deleteBusy) return;
    state.deleteBusy = true;
    try {
      await comboApi.deleteCombo(target.id);
      state.combos = state.combos.filter((combo) => combo.id !== target.id);
      showDashboardToast(translate('Combo "{name}" deleted', { name: target.name }));
      state.deleteDialogOpen = false;
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not delete combo'));
    } finally { state.deleteBusy = false; }
  }

  async function testTargetModel(key: number): Promise<void> {
    const draft = state.cfTargets.find((target) => target.key === key);
    if (!draft || state.testingKey !== null || draft.kind !== 'provider' || !draft.providerId || !draft.model.trim()) return;
    state.testingKey = key;
    try {
      const response = await modelTestApi.testModels([{ provider_id: draft.providerId, model: draft.model.trim() }]);
      const result = response.results[0];
      if (result?.test_passed) showDashboardToast(translate('Model test passed'));
      else if (result?.message) showDashboardToast(`${translate('Model test failed')}: ${result.message}`);
      else showDashboardToast(translate('Model test failed'));
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Model test failed'));
    } finally { state.testingKey = null; }
  }

  function targetLabel(target: { provider_id: string; model: string; combo_id?: string | null }): string {
    return targetLabelFor(target, providerNameById(), translate);
  }

  function clearFilters(): void { state.search = ''; state.strategyFilter = 'all'; state.statusFilter = 'all'; }

  const loadPreview = (id: string, protocol: Protocol, signal: AbortSignal) => comboApi.previewCombo(id, protocol, signal);
  const loadRecentRequests = (combo: GatewayCombo, signal: AbortSignal) => requestApi.requests({ route_id: combo.id, route_alias: combo.name, limit: 6 }, signal);
  function dispose(): void { generation += 1; }

  return {
    clearFilters, dispose, loadPreview, loadRecentRequests, load, loadAllProviderOptions, strategyLabel, openComboDialog, newTargetDraft,
    applyTargetSelection, addTarget, removeTarget, reorderTarget, moveTarget, handleDragStart, handleDragOver, handleDragEnd,
    handleDragKeydown, saveCombo, toggleCombo, copyComboId, duplicateCombo, openDelete, confirmDelete, targetLabel, testTargetModel,
    closeComboDialog,
    get combos() { return state.combos; }, set combos(value: GatewayCombo[]) { state.combos = value; },
    get providerOptions() { return state.providerOptions; }, set providerOptions(value: ComboProviderOption[]) { state.providerOptions = value; },
    get loading() { return state.loading; }, set loading(value: boolean) { state.loading = value; },
    get errorMessage() { return state.errorMessage; }, set errorMessage(value: string) { state.errorMessage = value; },
    get search() { return state.search; }, set search(value: string) { state.search = value; },
    get strategyFilter() { return state.strategyFilter; }, set strategyFilter(value: string) { state.strategyFilter = value; },
    get statusFilter() { return state.statusFilter; }, set statusFilter(value: string) { state.statusFilter = value; },
    get comboDialogOpen() { return state.comboDialogOpen; }, set comboDialogOpen(value: boolean) { state.comboDialogOpen = value; },
    get editingCombo() { return state.editingCombo; }, set editingCombo(value: GatewayCombo | null) { state.editingCombo = value; },
    get cfName() { return state.cfName; }, set cfName(value: string) { state.cfName = value; },
    get cfQuotaReserve() { return state.cfQuotaReserve; }, set cfQuotaReserve(value: string) { state.cfQuotaReserve = value; },
    get cfQuotaAvoid() { return state.cfQuotaAvoid; }, set cfQuotaAvoid(value: string) { state.cfQuotaAvoid = value; },
    get cfQuotaPreferReset() { return state.cfQuotaPreferReset; }, set cfQuotaPreferReset(value: boolean) { state.cfQuotaPreferReset = value; },
    get cfStrategy() { return state.cfStrategy; }, set cfStrategy(value: string) { state.cfStrategy = value; },
    get cfRetryUntilSuccess() { return state.cfRetryUntilSuccess; }, set cfRetryUntilSuccess(value: boolean) { state.cfRetryUntilSuccess = value; },
    get cfDescription() { return state.cfDescription; }, set cfDescription(value: string) { state.cfDescription = value; },
    get cfEnabled() { return state.cfEnabled; }, set cfEnabled(value: boolean) { state.cfEnabled = value; },
    get cfAcceptedProtocols() { return state.cfAcceptedProtocols; }, set cfAcceptedProtocols(value: ComboProtocol[]) { state.cfAcceptedProtocols = value; },
    get duplicateBusy() { return state.duplicateBusy; }, get togglingIds() { return state.togglingIds; },
    get cfTargets() { return state.cfTargets; }, set cfTargets(value: TargetDraft[]) { state.cfTargets = value; },
    get cfBusy() { return state.cfBusy; }, set cfBusy(value: boolean) { state.cfBusy = value; },
    get cfError() { return state.cfError; }, set cfError(value: string) { state.cfError = value; },
    get cfDirty() { return cfDirty(); }, get deleteDialogOpen() { return state.deleteDialogOpen; }, set deleteDialogOpen(value: boolean) { state.deleteDialogOpen = value; },
    get deleteTarget() { return state.deleteTarget; }, set deleteTarget(value: GatewayCombo | null) { state.deleteTarget = value; },
    get deleteBusy() { return state.deleteBusy; }, set deleteBusy(value: boolean) { state.deleteBusy = value; },
    get dragKey() { return state.dragKey; }, set dragKey(value: number | null) { state.dragKey = value; },
    get dragArmedKey() { return state.dragArmedKey; }, set dragArmedKey(value: number | null) { state.dragArmedKey = value; },
    get testingKey() { return state.testingKey; }, set testingKey(value: number | null) { state.testingKey = value; },
    get strategyItems() { return strategyItems(); }, get strategyHint() { return strategyHint(); }, get providerNameById() { return providerNameById(); },
    get nestableCombos() { return nestableCombos(); }, get filteredCombos() { return filteredCombos(); }, get enabledCombos() { return enabledCombos(); },
  };
}

export type CombosStore = ReturnType<typeof createCombosStore>;
