import { copyText } from '../../lib/clipboard';
import { modelTestApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { ModelTestResult, ModelTestTarget, Provider } from '../../lib/types';

type ModelTestView = ModelTestResult & { phase: 'pending' | 'passed' | 'failed' };
interface ModelTestToast { tone: 'success' | 'error'; title: string; message: string }

export function createModelTestsStore(getTr: () => Translate, getProvider: () => Provider, getModels: () => ModelTestTarget[], getManualModels: () => string[], onDeleteModel: (model: string) => Promise<void>) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const provider = (): Provider => getProvider();
  const models = (): ModelTestTarget[] => getModels();
  const manualModels = (): string[] => getManualModels();
  const INITIAL_RENDER_COUNT = 48;
  const CHUNK_SIZE = 36;
    let query = $state('');
    let modelTestStates = $state<Record<string, ModelTestView>>({});
    let selectedModelKeys = $state<string[]>([]);
    let displayLimit = $state(INITIAL_RENDER_COUNT);
    let listContainer = $state<HTMLElement | null>(null);
    let scrollTicking = false;
    let toast = $state<ModelTestToast | null>(null);
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    let copiedModelKey = $state('');
    let copyTimer: ReturnType<typeof setTimeout> | undefined;
    let deletingModelKey = $state('');
    let confirmingDeleteKey = $state('');
    let confirmDeleteTimer: ReturnType<typeof setTimeout> | undefined;

    const modelPrefix = $derived(provider()?.model_prefix || provider()?.id || '');
    const manualModelSet = $derived(new Set(manualModels()));
    const filteredModels = $derived(models().filter((item) => item.model.toLowerCase().includes(query.toLowerCase())));
    const visibleModels = $derived(filteredModels.slice(0, displayLimit));
    const visibleKeys = $derived(visibleModels.map(modelTestKey));
    const selectedKeysSet = $derived(new Set(selectedModelKeys));
    const selectedVisibleCount = $derived(visibleKeys.filter((key) => selectedKeysSet.has(key)).length);
    const allVisibleSelected = $derived(visibleKeys.length > 0 && selectedVisibleCount === visibleKeys.length);
    const selectedPendingCount = $derived(models().filter((target) => selectedKeysSet.has(modelTestKey(target)) && modelTestStates[modelTestKey(target)]?.phase === 'pending').length);
    const selectedTestableCount = $derived(selectedModelKeys.length - selectedPendingCount);

    let paginationResetKey = $state('');

    function modelTestKey(target: ModelTestTarget): string {
      return `${target.provider_id}:${target.model}`;
    }

    function loadMore(): void {
      if (displayLimit < filteredModels.length) {
        displayLimit = Math.min(displayLimit + CHUNK_SIZE, filteredModels.length);
      }
    }

    function handleScroll(event: Event): void {
      if (scrollTicking) return;
      scrollTicking = true;
      requestAnimationFrame(() => {
        scrollTicking = false;
        const target = event.target as HTMLElement;
        if (!target) return;
        if (target.scrollTop + target.clientHeight >= target.scrollHeight - 350) {
          loadMore();
        }
      });
    }

    function setupObserver(node: HTMLElement) {
      if (typeof IntersectionObserver === 'undefined') return;
      const observer = new IntersectionObserver((entries) => {
        if (entries[0]?.isIntersecting) {
          loadMore();
        }
      }, {
        root: listContainer,
        rootMargin: '350px',
      });
      observer.observe(node);
      return {
        destroy() {
          observer.disconnect();
        },
      };
    }

    function pruneRemovedModels(currentModels: ModelTestTarget[]): void {
      const allowedKeys = new Set(currentModels.map(modelTestKey));
      const selected = selectedModelKeys.filter((key) => allowedKeys.has(key));
      if (selected.length !== selectedModelKeys.length) selectedModelKeys = selected;
      const states = Object.fromEntries(Object.entries(modelTestStates).filter(([key]) => allowedKeys.has(key)));
      if (Object.keys(states).length !== Object.keys(modelTestStates).length) modelTestStates = states;
    }

    function toggleModel(target: ModelTestTarget, selected: boolean): void {
      const key = modelTestKey(target);
      selectedModelKeys = selected
        ? [...new Set([...selectedModelKeys, key])]
        : selectedModelKeys.filter((item) => item !== key);
    }

    function toggleVisibleModels(selected: boolean): void {
      const visible = new Set(visibleKeys);
      selectedModelKeys = selected
        ? [...new Set([...selectedModelKeys, ...visible])]
        : selectedModelKeys.filter((key) => !visible.has(key));
    }

    function showToast(tone: ModelTestToast['tone'], title: string, message: string): void {
      if (toastTimer) clearTimeout(toastTimer);
      toast = { tone, title, message };
      toastTimer = setTimeout(() => {
        toast = null;
        toastTimer = undefined;
      }, 6000);
    }

    function dismissToast(): void {
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = undefined;
      toast = null;
    }

    async function testModels(requestedTargets: ModelTestTarget[]): Promise<void> {
      const uniqueTargets = [...new Map(requestedTargets.map((target) => [modelTestKey(target), target])).values()];
      const pendingTargets = uniqueTargets.filter((target) => modelTestStates[modelTestKey(target)]?.phase !== 'pending');
      if (!pendingTargets.length) return;
      modelTestStates = {
        ...modelTestStates,
        ...Object.fromEntries(pendingTargets.map((target) => [modelTestKey(target), { ...target, test_passed: false, latency_ms: 0, phase: 'pending' as const }])),
      };

      const outcomes: ModelTestResult[] = [];
      for (let offset = 0; offset < pendingTargets.length; offset += 32) {
        const batch = pendingTargets.slice(offset, offset + 32);
        try {
          const response = await modelTestApi.testModels(batch);
          const byKey = new Map(response.results.map((result) => [modelTestKey(result), result]));
          const nextStates = { ...modelTestStates };
          for (const target of batch) {
            const result = byKey.get(modelTestKey(target)) ?? { ...target, test_passed: false, status: null, latency_ms: 0, message: translate('No test result was returned for this model.') };
            outcomes.push(result);
            nextStates[modelTestKey(target)] = { ...result, phase: result.test_passed ? 'passed' : 'failed' };
          }
          modelTestStates = nextStates;
        } catch (error) {
          const message = localizedError(error, 'Could not test models.', tr);
          const nextStates = { ...modelTestStates };
          for (const target of batch) {
            const result: ModelTestResult = { ...target, test_passed: false, status: null, latency_ms: 0, message };
            outcomes.push(result);
            nextStates[modelTestKey(target)] = { ...result, phase: 'failed' };
          }
          modelTestStates = nextStates;
        }
      }

      const passed = outcomes.filter((result) => result.test_passed).length;
      const failed = outcomes.length - passed;
      if (outcomes.length === 1) {
        const [result] = outcomes;
        const details = [translate('Tested in {duration} ms', { duration: result.latency_ms }), result.status != null ? translate('HTTP {status}', { status: result.status }) : '', result.message ?? '', result.provider_response_body ?? ''].filter(Boolean).join(' · ');
        showToast(result.test_passed ? 'success' : 'error', translate(result.test_passed ? 'Model test passed' : 'Model test failed'), `${provider().name} · ${result.model}${details ? ` · ${details}` : ''}`);
        return;
      }
      const failures = outcomes.filter((result) => !result.test_passed).slice(0, 2);
      const failureDetails = failures.map((result) => `${provider().name} · ${result.model}${result.status != null ? ` (${result.status})` : ''}`).join('; ');
      const summary = translate('{passed} passed, {failed} failed out of {count} models.', { passed, failed, count: outcomes.length });
      showToast(failed ? 'error' : 'success', translate(failed ? 'Model tests completed with failures' : 'All model tests passed'), failureDetails ? `${summary} ${failureDetails}` : summary);
    }

    function testSelected(): void {
      const selected = new Set(selectedModelKeys);
      void testModels(models().filter((target) => selected.has(modelTestKey(target))));
    }

    function clearConfirmDeleteTimer(): void {
      if (confirmDeleteTimer) {
        clearTimeout(confirmDeleteTimer);
        confirmDeleteTimer = undefined;
      }
    }

    async function handleDeleteClick(target: ModelTestTarget, key: string): Promise<void> {
      if (deletingModelKey) return;

      if (confirmingDeleteKey !== key) {
        clearConfirmDeleteTimer();
        confirmingDeleteKey = key;
        confirmDeleteTimer = setTimeout(() => {
          if (confirmingDeleteKey === key) {
            confirmingDeleteKey = '';
          }
        }, 3500);
        return;
      }

      clearConfirmDeleteTimer();
      confirmingDeleteKey = '';
      deletingModelKey = key;
      try {
        await onDeleteModel(target.model);
        showToast('success', translate('Model deleted.'), target.model);
      } catch (error) {
        showToast('error', translate('Could not delete model.'), localizedError(error, 'Could not delete model.', tr));
      } finally {
        if (deletingModelKey === key) deletingModelKey = '';
      }
    }

    async function copyModelId(modelName: string, key: string): Promise<void> {
      const formatted = `${modelPrefix}/${modelName}`;
      try {
        if (!(await copyText(formatted))) throw new Error('clipboard unavailable');
        copiedModelKey = key;
        if (copyTimer) clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          if (copiedModelKey === key) copiedModelKey = '';
        }, 2000);
      } catch {
        // Clipboard fallback
      }
    }
  function syncModels(): void { const list = models(); const key = query + '|' + list.map(modelTestKey).join(','); if (paginationResetKey !== key) { paginationResetKey = key; displayLimit = INITIAL_RENDER_COUNT; } pruneRemovedModels(list); }
  function mount() { syncModels(); return () => dispose(); }
  function dispose() { if (toastTimer) clearTimeout(toastTimer); if (copyTimer) clearTimeout(copyTimer); if (confirmDeleteTimer) clearTimeout(confirmDeleteTimer); }
  return { mount, dispose, syncModels, modelTestKey, loadMore, handleScroll, setupObserver, pruneRemovedModels, toggleModel, toggleVisibleModels, showToast, dismissToast, testModels, testSelected, handleDeleteClick, copyModelId, get query() { return query; }, set query(value: typeof query) { query = value; }, get modelTestStates() { return modelTestStates; }, set modelTestStates(value: typeof modelTestStates) { modelTestStates = value; }, get selectedModelKeys() { return selectedModelKeys; }, set selectedModelKeys(value: typeof selectedModelKeys) { selectedModelKeys = value; }, get displayLimit() { return displayLimit; }, set displayLimit(value: typeof displayLimit) { displayLimit = value; }, get listContainer() { return listContainer; }, set listContainer(value: typeof listContainer) { listContainer = value; }, get toast() { return toast; }, set toast(value: typeof toast) { toast = value; }, get copiedModelKey() { return copiedModelKey; }, set copiedModelKey(value: typeof copiedModelKey) { copiedModelKey = value; }, get deletingModelKey() { return deletingModelKey; }, set deletingModelKey(value: typeof deletingModelKey) { deletingModelKey = value; }, get confirmingDeleteKey() { return confirmingDeleteKey; }, set confirmingDeleteKey(value: typeof confirmingDeleteKey) { confirmingDeleteKey = value; }, get modelPrefix() { return modelPrefix; }, get manualModelSet() { return manualModelSet; }, get filteredModels() { return filteredModels; }, get visibleModels() { return visibleModels; }, get visibleKeys() { return visibleKeys; }, get selectedKeysSet() { return selectedKeysSet; }, get selectedVisibleCount() { return selectedVisibleCount; }, get allVisibleSelected() { return allVisibleSelected; }, get selectedPendingCount() { return selectedPendingCount; }, get selectedTestableCount() { return selectedTestableCount; }, INITIAL_RENDER_COUNT, CHUNK_SIZE };
}

export type ModelTestsStore = ReturnType<typeof createModelTestsStore>;
