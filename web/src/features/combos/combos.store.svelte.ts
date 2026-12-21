import { COMBO_STRATEGIES, normalizeWeight, WEIGHT_DEFAULT, comboApi, modelTestApi, requestApi, statisticsApi } from '../../lib/api';
import { comboUsage as comboUsageFor, filteredCombos as filteredCombosFor, routeStatsSnapshot, strategyLabel as strategyLabelFor, successPct as successPctFor, targetLabel as targetLabelFor, duplicatePayload, flippedCombos } from './combos.stats';
import { buildComboTargets, nextTargetAfterSelection, reorderTargets, targetsFromCombo } from './combos.targets';
import { showDashboardToast } from '../../lib/dashboard-ui';
import { MAX_COMBO_TARGETS } from './combo.types';
import { copyText } from '../../lib/clipboard';
import type { Translate } from '../../lib/format';
import type { ComboProviderOption, GatewayCombo, Protocol, RouteBreakdown } from '../../lib/types';

export type TargetKind = '' | 'provider' | 'combo';
export interface TargetDraft { key: number; kind: TargetKind; providerId: string; model: string; comboId: string; enabled: boolean; weight: number; priority?: number; protocol?: import('../../lib/types').ComboTarget['protocol']; }
export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';

export function createCombosStore(getTr: () => Translate, onConnectionChange: (state: ConnectionState) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  let combos = $state<GatewayCombo[]>([]);
  let providerOptions = $state<ComboProviderOption[]>([]);
  let routeStats = $state(new Map<string, RouteBreakdown>());
  let routeBreakdownTruncated = $state(false);
  let routeBreakdownAvailable = $state(false);
  let routeStatisticsUnavailable = $state(false);
  let routeBreakdownComplete = $state(false);
  let loading = $state(true);
  let errorMessage = $state('');
  let generation = 0;

  let search = $state('');
  let strategyFilter = $state('all');
  let statusFilter = $state('all');

  let comboDialogOpen = $state(false);
  let editingCombo = $state<GatewayCombo | null>(null);
  let cfName = $state('');
  let cfStrategy = $state('priority');
  let cfRetryUntilSuccess = $state(false);
  let cfDescription = $state('');
  let cfEnabled = $state(true);
  let cfTargets = $state<TargetDraft[]>([]);
  let nextTargetKey = 1;
  let cfBusy = $state(false);
  let cfError = $state('');
  let cfSnapshot = $state('');
  let testingKey = $state<number | null>(null);

  function comboFormSnapshot(): string {
    return JSON.stringify({
      name: cfName.trim(),
      strategy: cfStrategy,
      description: cfDescription.trim(),
      enabled: cfEnabled,
      retry: cfRetryUntilSuccess,
      targets: cfTargets.map(({ kind, providerId, model, comboId, enabled, weight, priority }) => ({ kind, providerId, model, comboId, enabled, weight, priority })),
    });
  }

  const cfDirty = $derived(comboFormSnapshot() !== cfSnapshot);

  const strategyItems = $derived([
    ...COMBO_STRATEGIES.map((strategy) => ({ label: translate(strategy.label), value: strategy.value as string })),
    { label: translate('Round robin'), value: 'round_robin' },
  ]);
  const strategyHint = $derived.by(() => {
    if (cfStrategy === 'weighted') return translate('Weighted routing picks targets in proportion to their weight.');
    if (cfStrategy === 'lowest_cost') return translate('Lowest Cost sends each request to the cheapest healthy target.');
    if (cfStrategy === 'lowest_latency') return translate('Lowest Latency sends each request to the fastest healthy target.');
    if (cfStrategy === 'round_robin') return translate('Round robin cycles through healthy targets in order.');
    return translate('Priority tries targets from top to bottom and moves on when one fails.');
  });

  let deleteDialogOpen = $state(false);
  let deleteTarget = $state<GatewayCombo | null>(null);
  let deleteBusy = $state(false);
  let duplicateBusy = $state(false);
  let togglingIds = $state<string[]>([]);

  const providerNameById = $derived(new Map(providerOptions.map((p) => [p.id, p.name])));

  const nestableCombos = $derived(combos.filter((c) => c.id !== editingCombo?.id));

  const filteredCombos = $derived.by(() => filteredCombosFor(combos, search, strategyFilter, statusFilter, providerNameById));

  const enabledCombos = $derived(combos.filter((c) => c.enabled !== false).length);
  const totalTargets = $derived(combos.reduce((n, c) => n + c.targets.length, 0));
  const usageComplete = $derived(routeBreakdownAvailable && routeBreakdownComplete && !routeBreakdownTruncated);
  const totals = $derived(combos.reduce((sum, combo) => {
    const usage = comboUsage(combo);
    sum.requests += usage?.requests ?? 0;
    sum.successes += usage?.successes ?? 0;
    return sum;
  }, { requests: 0, successes: 0 }));

  function strategyLabel(strategy: string): string { return strategyItems.find((item) => item.value === strategy)?.label ?? strategyLabelFor(strategy); }

  function comboUsage(combo: GatewayCombo): RouteBreakdown | null { return comboUsageFor(routeStats, combo); }

  function successPct(combo: GatewayCombo): number | null { return successPctFor(routeStats, combo); }

  async function load(): Promise<void> {
    const gen = ++generation;
    loading = true;
    errorMessage = '';
    onConnectionChange('loading');
    try {
      const [comboRows, options, statistics] = await Promise.all([
        comboApi.combos(),
        loadAllProviderOptions(),
        statisticsApi.statistics('1d').catch(() => null),
      ]);
      if (gen !== generation) return;
      combos = comboRows;
      providerOptions = options;
      const snapshot = routeStatsSnapshot(statistics);
      routeStats = snapshot.routeStats;
      routeBreakdownTruncated = snapshot.routeBreakdownTruncated;
      routeBreakdownAvailable = snapshot.routeBreakdownAvailable;
      routeStatisticsUnavailable = snapshot.routeStatisticsUnavailable;
      routeBreakdownComplete = snapshot.routeBreakdownComplete;
      onConnectionChange('loaded');
    } catch (error) {
      if (gen !== generation) return;
      errorMessage = error instanceof Error ? error.message : translate('Could not load combos.');
      onConnectionChange('error');
    } finally {
      if (gen === generation) loading = false;
    }
  }

  async function loadAllProviderOptions(): Promise<ComboProviderOption[]> {
    const all: ComboProviderOption[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 20; i++) {
      const page = await comboApi.comboProviderOptions(cursor);
      all.push(...page.providers);
      if (!page.next_cursor) break;
      cursor = page.next_cursor;
    }
    return all;
  }

  function openComboDialog(combo: GatewayCombo | null): void {
    editingCombo = combo;
    cfError = '';
    nextTargetKey = 1;
    if (combo) {
      cfName = combo.name;
      cfStrategy = combo.strategy;
      cfRetryUntilSuccess = combo.retry_until_success === true;
      cfDescription = combo.description ?? '';
      cfEnabled = combo.enabled !== false;
      cfTargets = targetsFromCombo(combo.targets, () => nextTargetKey++).filter(targetHasInput);
    } else {
      cfName = '';
      cfStrategy = 'priority';
      cfRetryUntilSuccess = false;
      cfDescription = '';
      cfEnabled = true;
      cfTargets = [];
    }
    cfSnapshot = comboFormSnapshot();
    comboDialogOpen = true;
  }

  function targetHasInput(target: TargetDraft): boolean {
    return Boolean(target.providerId.trim())
      || Boolean(target.model.trim())
      || Boolean(target.comboId.trim());
  }

  function closeComboDialog(): void {
    comboDialogOpen = false;
    cfError = '';
    cfBusy = false;
    cfSnapshot = comboFormSnapshot();
  }

  function newTargetDraft(): TargetDraft {
    return { key: nextTargetKey++, kind: '', providerId: '', model: '', comboId: '', enabled: true, weight: WEIGHT_DEFAULT };
  }


  function applyTargetSelection(
    key: number,
    kind: 'provider' | 'combo',
    providerId: string,
    comboId: string,
  ): void {
    cfTargets = nextTargetAfterSelection(cfTargets, key, kind, providerId, comboId);
  }

  function addTarget(): void {
    if (cfTargets.length >= MAX_COMBO_TARGETS) return;
    const priority = Math.min(4_294_967_295, Math.max(0, ...cfTargets.map((target, index) => target.priority ?? index + 1)) + 1);
    cfTargets = [...cfTargets, { ...newTargetDraft(), priority }];
  }

  function removeTarget(index: number): void {
    cfTargets = cfTargets.filter((_, i) => i !== index);
  }

  function reorderTarget(from: number, to: number): void {
    if (from === to || to < 0 || to >= cfTargets.length) return;
    cfTargets = reorderTargets(cfTargets, from, to).map((target, index) => ({ ...target, priority: index + 1 }));
  }

  function moveTarget(index: number, direction: -1 | 1): void {
    reorderTarget(index, index + direction);
  }

  let dragKey = $state<number | null>(null);
  let dragArmedKey = $state<number | null>(null);

  function handleDragStart(event: DragEvent, key: number): void {
    if (dragArmedKey !== key) {
      event.preventDefault();
      return;
    }
    dragArmedKey = null;
    dragKey = key;
    if (event.dataTransfer) {
      event.dataTransfer.setData('text/plain', String(key));
      event.dataTransfer.effectAllowed = 'move';
    }
  }

  function handleDragOver(event: DragEvent, index: number): void {
    if (dragKey === null) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const from = cfTargets.findIndex((target) => target.key === dragKey);
    if (from >= 0 && from !== index) reorderTarget(from, index);
  }

  function handleDragEnd(): void {
    dragKey = null;
    dragArmedKey = null;
  }

  function handleDragKeydown(event: KeyboardEvent, index: number): void {
    const direction = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (direction !== 0) {
      event.preventDefault();
      moveTarget(index, direction as -1 | 1);
    }
  }

  async function saveCombo(): Promise<void> {
    const name = cfName.trim();
    if (!name || cfBusy) return;
    if (cfTargets.some((t) => !((t.kind === 'provider' && t.providerId && t.model.trim()) || (t.kind === 'combo' && t.comboId)))) {
      cfError = translate('Add at least one target with a provider and model, or a nested combo.');
      return;
    }
    const targets = buildComboTargets(cfTargets, cfStrategy);
    if (!targets.length) {
      cfError = translate('Add at least one target with a provider and model, or a nested combo.');
      return;
    }
    cfBusy = true;
    cfError = '';
    try {
      if (editingCombo) {
        await comboApi.updateCombo(editingCombo.id, { name, strategy: cfStrategy, retry_until_success: cfRetryUntilSuccess, enabled: cfEnabled, description: cfDescription.trim(), accepted_protocols: editingCombo.accepted_protocols, expected_updated_at: editingCombo.updated_at, targets });
        showDashboardToast(translate('Combo "{name}" updated', { name }));
      } else {
        await comboApi.createCombo({
          name,
          strategy: cfStrategy,
          retry_until_success: cfRetryUntilSuccess,
          accepted_protocols: ['chat_completions', 'responses', 'messages'],
          enabled: cfEnabled,
          description: cfDescription.trim(),
          targets,
        });
        showDashboardToast(translate('Combo "{name}" created', { name }));
      }
      closeComboDialog();
      await load();
    } catch (error) {
      cfError = error instanceof Error ? error.message : translate('Could not save combo.');
    } finally {
      cfBusy = false;
    }
  }

  async function toggleCombo(combo: GatewayCombo): Promise<void> {
    if (togglingIds.includes(combo.id)) return;
    togglingIds = [...togglingIds, combo.id];
    const next = !(combo.enabled !== false);
    combos = flippedCombos(combos, combo, next);
    try {
      const result = await comboApi.setComboEnabled(combo.id, next, combo.updated_at);
      combos = combos.map((c) => c.id === combo.id ? { ...c, updated_at: result.updated_at } : c);
      showDashboardToast(next ? translate('{combo} enabled', { combo: combo.name }) : translate('{combo} disabled', { combo: combo.name }));
    } catch (error) {
      combos = flippedCombos(combos, combo, !next);
      showDashboardToast(error instanceof Error ? error.message : translate('Update failed'));
    } finally {
      togglingIds = togglingIds.filter((id) => id !== combo.id);
    }
  }

  async function copyComboId(combo: GatewayCombo): Promise<void> {
    try {
      if (!(await copyText(combo.name))) throw new Error('clipboard unavailable');
      showDashboardToast(translate('Copied "{name}"', { name: combo.name }));
    } catch {
      showDashboardToast(translate('Copy failed'));
    }
  }

  async function duplicateCombo(combo: GatewayCombo): Promise<void> {
    if (duplicateBusy) return;
    duplicateBusy = true;
    const payload = duplicatePayload(combo, combos);
    try {
      await comboApi.createCombo(payload);
      showDashboardToast(translate('Duplicated as "{name}"', { name: payload.name }));
      await load();
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not duplicate combo'));
    } finally {
      duplicateBusy = false;
    }
  }

  function openDelete(combo: GatewayCombo): void {
    deleteTarget = combo;
    deleteDialogOpen = true;
  }

  async function confirmDelete(): Promise<void> {
    if (!deleteTarget || deleteBusy) return;
    deleteBusy = true;
    try {
      await comboApi.deleteCombo(deleteTarget.id);
      combos = combos.filter((c) => c.id !== deleteTarget?.id);
      showDashboardToast(translate('Combo "{name}" deleted', { name: deleteTarget.name }));
      deleteDialogOpen = false;
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not delete combo'));
    } finally {
      deleteBusy = false;
    }
  }

  async function testTargetModel(key: number): Promise<void> {
    const draft = cfTargets.find((target) => target.key === key);
    if (!draft || testingKey !== null || draft.kind !== 'provider' || !draft.providerId || !draft.model.trim()) return;
    testingKey = key;
    try {
      const response = await modelTestApi.testModels([
        { provider_id: draft.providerId, model: draft.model.trim() },
      ] as Parameters<typeof modelTestApi.testModels>[0]);
      const result = response.results[0];
      if (result?.test_passed) {
        showDashboardToast(translate('Model test passed'));
      } else if (result?.message) {
        showDashboardToast(`${translate('Model test failed')}: ${result.message}`);
      } else {
        showDashboardToast(translate('Model test failed'));
      }
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Model test failed'));
    } finally {
      testingKey = null;
    }
  }

  function targetLabel(target: { provider_id: string; model: string; combo_id?: string | null }): string {
    return targetLabelFor(target, providerNameById, translate);
  }

  function clearFilters(): void {
    search = '';
    strategyFilter = 'all';
    statusFilter = 'all';
  }

  const loadPreview = (id: string, protocol: Protocol, signal: AbortSignal) => comboApi.previewCombo(id, protocol, signal);
  const loadRecentRequests = (combo: GatewayCombo, signal: AbortSignal) =>
    requestApi.requests({ route_id: combo.id, route_alias: combo.name, limit: 6 }, signal);

  function dispose() { generation += 1; }
  return { clearFilters, dispose, loadPreview, loadRecentRequests, get combos() { return combos; }, set combos(value: typeof combos) { combos = value; }, get providerOptions() { return providerOptions; }, set providerOptions(value: typeof providerOptions) { providerOptions = value; }, get routeStats() { return routeStats; }, set routeStats(value: typeof routeStats) { routeStats = value; }, get routeBreakdownTruncated() { return routeBreakdownTruncated; }, set routeBreakdownTruncated(value: typeof routeBreakdownTruncated) { routeBreakdownTruncated = value; }, get routeBreakdownAvailable() { return routeBreakdownAvailable; }, set routeBreakdownAvailable(value: typeof routeBreakdownAvailable) { routeBreakdownAvailable = value; }, get routeStatisticsUnavailable() { return routeStatisticsUnavailable; }, set routeStatisticsUnavailable(value: typeof routeStatisticsUnavailable) { routeStatisticsUnavailable = value; }, get routeBreakdownComplete() { return routeBreakdownComplete; }, set routeBreakdownComplete(value: typeof routeBreakdownComplete) { routeBreakdownComplete = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get search() { return search; }, set search(value: typeof search) { search = value; }, get strategyFilter() { return strategyFilter; }, set strategyFilter(value: typeof strategyFilter) { strategyFilter = value; }, get statusFilter() { return statusFilter; }, set statusFilter(value: typeof statusFilter) { statusFilter = value; }, get comboDialogOpen() { return comboDialogOpen; }, set comboDialogOpen(value: typeof comboDialogOpen) { comboDialogOpen = value; }, get editingCombo() { return editingCombo; }, set editingCombo(value: typeof editingCombo) { editingCombo = value; }, get cfName() { return cfName; }, set cfName(value: typeof cfName) { cfName = value; }, get cfStrategy() { return cfStrategy; }, set cfStrategy(value: typeof cfStrategy) { cfStrategy = value; }, get cfRetryUntilSuccess() { return cfRetryUntilSuccess; }, set cfRetryUntilSuccess(value: typeof cfRetryUntilSuccess) { cfRetryUntilSuccess = value; }, get cfDescription() { return cfDescription; }, set cfDescription(value: string) { cfDescription = value; }, get cfEnabled() { return cfEnabled; }, set cfEnabled(value: boolean) { cfEnabled = value; }, get duplicateBusy() { return duplicateBusy; }, get togglingIds() { return togglingIds; }, get cfTargets() { return cfTargets; }, set cfTargets(value: typeof cfTargets) { cfTargets = value; }, get cfBusy() { return cfBusy; }, set cfBusy(value: typeof cfBusy) { cfBusy = value; }, get cfError() { return cfError; }, set cfError(value: typeof cfError) { cfError = value; }, get cfDirty() { return cfDirty; }, closeComboDialog, get deleteDialogOpen() { return deleteDialogOpen; }, set deleteDialogOpen(value: typeof deleteDialogOpen) { deleteDialogOpen = value; }, get deleteTarget() { return deleteTarget; }, set deleteTarget(value: typeof deleteTarget) { deleteTarget = value; }, get deleteBusy() { return deleteBusy; }, set deleteBusy(value: typeof deleteBusy) { deleteBusy = value; }, get dragKey() { return dragKey; }, set dragKey(value: typeof dragKey) { dragKey = value; }, get dragArmedKey() { return dragArmedKey; }, set dragArmedKey(value: typeof dragArmedKey) { dragArmedKey = value; }, get testingKey() { return testingKey; }, set testingKey(value: typeof testingKey) { testingKey = value; }, get strategyItems() { return strategyItems; }, get strategyHint() { return strategyHint; }, get providerNameById() { return providerNameById; }, get nestableCombos() { return nestableCombos; }, get filteredCombos() { return filteredCombos; }, get enabledCombos() { return enabledCombos; }, get totalTargets() { return totalTargets; }, get usageComplete() { return usageComplete; }, get totals() { return totals; }, strategyLabel, comboUsage, successPct, load, loadAllProviderOptions, openComboDialog, newTargetDraft, applyTargetSelection, addTarget, removeTarget, reorderTarget, moveTarget, handleDragStart, handleDragOver, handleDragEnd, handleDragKeydown, saveCombo, toggleCombo, copyComboId, duplicateCombo, openDelete, confirmDelete, targetLabel, testTargetModel };
}

export type CombosStore = ReturnType<typeof createCombosStore>;
