import { COMBO_STRATEGIES, normalizeWeight, WEIGHT_DEFAULT, comboApi, modelTestApi, statisticsApi } from '../../lib/api';
import { comboUsage as comboUsageFor, filteredCombos as filteredCombosFor, routeStatsSnapshot, strategyLabel as strategyLabelFor, successPct as successPctFor, targetLabel as targetLabelFor, duplicatePayload, flippedCombos } from './combos.stats';
import { buildComboTargets, nextTargetAfterSelection, reorderTargets, rowColumns as rowColumnsFor, targetsFromCombo } from './combos.targets';
import { cyclingComboIds } from './references';
import { confirmAction, showDashboardToast } from '../../lib/dashboard-ui';
import { copyText } from '../../lib/clipboard';
import type { Translate } from '../../lib/format';
import type { ComboProviderOption, GatewayCombo, RouteBreakdown } from '../../lib/types';

export type TargetKind = '' | 'provider' | 'combo';
export interface TargetDraft { key: number; kind: TargetKind; providerId: string; model: string; comboId: string; enabled: boolean; weight: number; }
export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';

export function createCombosStore(getTr: () => Translate, onConnectionChange: (state: ConnectionState) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  type TargetKind = '' | 'provider' | 'combo';

  interface TargetDraft {
    key: number;
    kind: TargetKind;
    providerId: string;
    model: string;
    comboId: string;
    enabled: boolean;
    weight: number;
  }

  let combos = $state<GatewayCombo[]>([]);
  let providerOptions = $state<ComboProviderOption[]>([]);
  let routeStats = $state(new Map<string, RouteBreakdown>());
  let routeBreakdownTruncated = $state(false);
  let routeBreakdownAvailable = $state(false);
  let routeStatisticsUnavailable = $state(false);
  let routeBreakdownComplete = $state(false);
  let loading = $state(true);
  const routeWindowTrend = $derived(
    `${translate('Last 24 hours')} · ${translate('attempts')}${routeStatisticsUnavailable || !routeBreakdownAvailable || routeBreakdownTruncated || !routeBreakdownComplete ? ` · ${translate('Statistics are incomplete')}` : ''}`,
  );
  let errorMessage = $state('');
  let generation = 0;

  let search = $state('');
  let strategyFilter = $state('all');

  // Combo dialog
  let comboDialogOpen = $state(false);
  let editingCombo = $state<GatewayCombo | null>(null);
  let cfName = $state('');
  let cfStrategy = $state('priority');
  let cfRetryUntilSuccess = $state(false);
  let cfTargets = $state<TargetDraft[]>([]);
  let nextTargetKey = 1;
  let cfBusy = $state(false);
  let cfError = $state('');
  // Stable per-dialog idempotency key: a create whose response is lost can be
  // retried with the same key and the server replays it instead of colliding.
  let cfIdempotencyKey = '';
  let testingKey = $state<number | null>(null);

  // Keep legacy round-robin available so existing combos remain editable while
  // the smart-routing strategies are offered alongside it.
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

  // Delete dialog
  let deleteDialogOpen = $state(false);
  let deleteTarget = $state<GatewayCombo | null>(null);
  let deleteBusy = $state(false);

  const providerNameById = $derived(new Map(providerOptions.map((p) => [p.id, p.name])));
  // A combo cannot nest itself or any combo that already reaches it: nesting
  // one of those would close a reference cycle the save path rejects, so the
  // editor never offers them. A combo already selected in a draft row stays
  // listed so the row keeps displaying its current selection. When creating
  // (no root id) nothing is blocked, matching `cyclingComboIds`.
  const nestableCombos = $derived.by(() => {
    const blocked = cyclingComboIds(combos, editingCombo?.id);
    const selected = new Set(
      cfTargets.filter((t) => t.kind === 'combo' && t.comboId).map((t) => t.comboId),
    );
    return combos.filter((c) => !blocked.has(c.id) || selected.has(c.id));
  });

  const filteredCombos = $derived.by(() => filteredCombosFor(combos, search, strategyFilter));

  const enabledCombos = $derived(combos.filter((c) => c.enabled !== false).length);
  const totalTargets = $derived(combos.reduce((n, c) => n + c.targets.length, 0));
  const strategies = $derived(new Set(combos.map((c) => c.strategy)).size);

  function strategyLabel(strategy: string): string { return strategyLabelFor(strategy); }

  function comboUsage(combo: GatewayCombo): RouteBreakdown | null { return comboUsageFor(routeStats, combo); }

  function successPct(combo: GatewayCombo): number | null { return successPctFor(routeStats, combo); }

  async function load(): Promise<void> {
    const gen = ++generation;
    loading = true;
    errorMessage = '';
    onConnectionChange('loading');
    try {
      const [comboPage, options, statistics] = await Promise.all([
        comboApi.combosWithSkipped(),
        loadAllProviderOptions(),
        statisticsApi.statistics('1d').catch(() => null),
      ]);
      if (gen !== generation) return;
      combos = comboPage.combos;
      if (comboPage.skippedIds.length > 0) {
        // Corrupt records are skipped server-side; surface them so the
        // operator knows some combos are missing instead of vanishing.
        showDashboardToast(translate('{count} combo records are corrupt and were skipped: {ids}', { count: comboPage.skippedIds.length, ids: comboPage.skippedIds.join(', ') }));
      }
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
    cfIdempotencyKey = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `combo-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
    if (combo) {
      cfName = combo.name;
      cfStrategy = combo.strategy;
      cfRetryUntilSuccess = combo.retry_until_success === true;
      cfTargets = targetsFromCombo(combo.targets, () => nextTargetKey++);
    } else {
      cfName = '';
      cfStrategy = 'priority';
      cfRetryUntilSuccess = false;
      cfTargets = [newTargetDraft()];
    }
    comboDialogOpen = true;
  }

  function newTargetDraft(): TargetDraft {
    return { key: nextTargetKey++, kind: '', providerId: '', model: '', comboId: '', enabled: true, weight: WEIGHT_DEFAULT };
  }

  /** Static class strings so Tailwind can extract every grid template. */
  function rowColumns(kind: TargetKind): string { return rowColumnsFor(cfStrategy, kind); }

  /** The unified target picker decides the kind: a combo entry makes the row
   * a nested-combo target, anything else is a provider target. The fields the
   * kind ignores reset so a row never carries both forms. Re-selecting the
   * row's current provider keeps its model. */
  function applyTargetSelection(
    key: number,
    kind: 'provider' | 'combo',
    providerId: string,
    comboId: string,
  ): void {
    cfTargets = nextTargetAfterSelection(cfTargets, key, kind, providerId, comboId);
  }

  function addTarget(): void {
    cfTargets = [...cfTargets, newTargetDraft()];
  }

  function removeTarget(index: number): void {
    cfTargets = cfTargets.filter((_, i) => i !== index);
  }

  function reorderTarget(from: number, to: number): void {
    cfTargets = reorderTargets(cfTargets, from, to);
  }

  function moveTarget(index: number, direction: -1 | 1): void {
    reorderTarget(index, index + direction);
  }

  // Drag-and-drop reordering. The row is the draggable (so the drag image is
  // the whole row, and the browser retargets dragstart to it), but a drag may
  // only start after the pointer went down on the handle — the arm flag — so
  // text selection inside the pickers keeps working. Rows reorder live under
  // the pointer and every row keeps its stable key. The handle also reorders
  // with the arrow keys so the same capability exists without a pointer.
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
    const targets = buildComboTargets(cfTargets, cfStrategy);
    if (!targets.length) {
      cfError = translate('Add at least one target with a provider and model, or a nested combo.');
      return;
    }
    cfBusy = true;
    cfError = '';
    try {
      if (editingCombo) {
        // Echo the protocols the combo already accepts: omitting them lets the
        // server default widen the combo to every protocol on each save. The
        // CAS token turns a concurrent edit into a visible 409 instead of a
        // silent overwrite.
        const accepted = editingCombo.accepted_protocols?.length
          ? editingCombo.accepted_protocols
          : ['chat_completions', 'responses', 'messages'] as GatewayCombo['accepted_protocols'];
        await comboApi.updateCombo(editingCombo.id, {
          name,
          strategy: cfStrategy,
          retry_until_success: cfRetryUntilSuccess,
          enabled: editingCombo.enabled !== false,
          accepted_protocols: accepted,
          ...(editingCombo.updated_at ? { expected_updated_at: editingCombo.updated_at } : {}),
          targets,
        });
        showDashboardToast(translate('Combo "{name}" updated', { name }));
      } else {
        await comboApi.createCombo({
          name,
          strategy: cfStrategy,
          retry_until_success: cfRetryUntilSuccess,
          accepted_protocols: ['chat_completions', 'responses', 'messages'],
          enabled: true,
          targets,
        }, cfIdempotencyKey || undefined);
        showDashboardToast(translate('Combo "{name}" created', { name }));
      }
      comboDialogOpen = false;
      await load();
    } catch (error) {
      cfError = error instanceof Error ? error.message : translate('Could not save combo.');
    } finally {
      cfBusy = false;
    }
  }

  async function toggleCombo(combo: GatewayCombo): Promise<void> {
    const next = !(combo.enabled !== false);
    combos = flippedCombos(combos, combo, next);
    try {
      // PATCH only touches `enabled`; a PUT with just {enabled} is rejected
      // because `name` is required. Send the CAS token so a concurrent edit
      // surfaces as a conflict, and adopt the server's new stamp.
      const result = await comboApi.setComboEnabled(combo.id, next, combo.updated_at);
      if (result.updated_at) {
        combos = combos.map((c) => (c.id === combo.id ? { ...c, updated_at: result.updated_at } : c));
      }
      showDashboardToast(next ? translate('{combo} enabled', { combo: combo.name }) : translate('{combo} disabled', { combo: combo.name }));
    } catch (error) {
      combos = flippedCombos(combos, combo, !next);
      showDashboardToast(error instanceof Error ? error.message : translate('Update failed'));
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
    const confirmed = await confirmAction(translate('Duplicate combo "{name}"?', { name: combo.name }), translate('Duplicate combo'));
    if (!confirmed) return;
    try {
      await comboApi.createCombo(duplicatePayload(combo));
      showDashboardToast(translate('Duplicated as "{name}"', { name: `${combo.name}-copy` }));
      await load();
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not duplicate combo'));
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
        showDashboardToast(result.message);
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


  function dispose() { generation += 1; }
  return { dispose, get combos() { return combos; }, set combos(value: typeof combos) { combos = value; }, get providerOptions() { return providerOptions; }, set providerOptions(value: typeof providerOptions) { providerOptions = value; }, get routeStats() { return routeStats; }, set routeStats(value: typeof routeStats) { routeStats = value; }, get routeBreakdownTruncated() { return routeBreakdownTruncated; }, set routeBreakdownTruncated(value: typeof routeBreakdownTruncated) { routeBreakdownTruncated = value; }, get routeBreakdownAvailable() { return routeBreakdownAvailable; }, set routeBreakdownAvailable(value: typeof routeBreakdownAvailable) { routeBreakdownAvailable = value; }, get routeStatisticsUnavailable() { return routeStatisticsUnavailable; }, set routeStatisticsUnavailable(value: typeof routeStatisticsUnavailable) { routeStatisticsUnavailable = value; }, get routeBreakdownComplete() { return routeBreakdownComplete; }, set routeBreakdownComplete(value: typeof routeBreakdownComplete) { routeBreakdownComplete = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get search() { return search; }, set search(value: typeof search) { search = value; }, get strategyFilter() { return strategyFilter; }, set strategyFilter(value: typeof strategyFilter) { strategyFilter = value; }, get comboDialogOpen() { return comboDialogOpen; }, set comboDialogOpen(value: typeof comboDialogOpen) { comboDialogOpen = value; }, get editingCombo() { return editingCombo; }, set editingCombo(value: typeof editingCombo) { editingCombo = value; }, get cfName() { return cfName; }, set cfName(value: typeof cfName) { cfName = value; }, get cfStrategy() { return cfStrategy; }, set cfStrategy(value: typeof cfStrategy) { cfStrategy = value; }, get cfRetryUntilSuccess() { return cfRetryUntilSuccess; }, set cfRetryUntilSuccess(value: typeof cfRetryUntilSuccess) { cfRetryUntilSuccess = value; }, get cfTargets() { return cfTargets; }, set cfTargets(value: typeof cfTargets) { cfTargets = value; }, get cfBusy() { return cfBusy; }, set cfBusy(value: typeof cfBusy) { cfBusy = value; }, get cfError() { return cfError; }, set cfError(value: typeof cfError) { cfError = value; }, get deleteDialogOpen() { return deleteDialogOpen; }, set deleteDialogOpen(value: typeof deleteDialogOpen) { deleteDialogOpen = value; }, get deleteTarget() { return deleteTarget; }, set deleteTarget(value: typeof deleteTarget) { deleteTarget = value; }, get deleteBusy() { return deleteBusy; }, set deleteBusy(value: typeof deleteBusy) { deleteBusy = value; }, get dragKey() { return dragKey; }, set dragKey(value: typeof dragKey) { dragKey = value; }, get dragArmedKey() { return dragArmedKey; }, set dragArmedKey(value: typeof dragArmedKey) { dragArmedKey = value; }, get testingKey() { return testingKey; }, set testingKey(value: typeof testingKey) { testingKey = value; }, get routeWindowTrend() { return routeWindowTrend; }, get strategyItems() { return strategyItems; }, get strategyHint() { return strategyHint; }, get providerNameById() { return providerNameById; }, get nestableCombos() { return nestableCombos; }, get filteredCombos() { return filteredCombos; }, get enabledCombos() { return enabledCombos; }, get totalTargets() { return totalTargets; }, get strategies() { return strategies; }, strategyLabel, comboUsage, successPct, load, loadAllProviderOptions, openComboDialog, newTargetDraft, rowColumns, applyTargetSelection, addTarget, removeTarget, reorderTarget, moveTarget, handleDragStart, handleDragOver, handleDragEnd, handleDragKeydown, saveCombo, toggleCombo, copyComboId, duplicateCombo, openDelete, confirmDelete, targetLabel, testTargetModel };
}

export type CombosStore = ReturnType<typeof createCombosStore>;
