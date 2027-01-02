import { createEffect, createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import { modelTestApi } from '../../../lib/api';
import { copyText } from '../../../lib/browser/clipboard';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import type { ModelTestResult, ModelTestTarget, Provider } from '../../../lib/types';
import { type ModelTestToast } from './ProviderModelTestToast';

type ModelTestView = ModelTestResult & { phase: 'pending' | 'passed' | 'failed' };

export interface ProviderModelTestsSolidProps {
  provider: Provider;
  models: ModelTestTarget[];
  manualModels?: string[];
  tr: Translate;
  onDeleteModel: (model: string) => Promise<void>;
}

const PAGE_SIZE = 48;

const PAGE_STEP = 36;

export function createProviderModelTestsStore(props: ProviderModelTestsSolidProps) {
  const modelList = createMemo(() => props.models ?? []);
  const manualModelSet = createMemo(() => new Set(props.manualModels ?? []));
  const modelPrefix = () => props.provider.model_prefix || props.provider.id || '';
  const [query, setQuery] = createSignal('');
  const [modelTestStates, setModelTestStates] = createSignal<Record<string, ModelTestView>>({});
  const [selectedModelKeys, setSelectedModelKeys] = createSignal<string[]>([]);
  const [displayLimit, setDisplayLimit] = createSignal(PAGE_SIZE);
  const [toast, setToast] = createSignal<ModelTestToast | null>(null);
  const [copiedModelKey, setCopiedModelKey] = createSignal('');
  const [deletingModelKey, setDeletingModelKey] = createSignal('');
  const [confirmingDeleteKey, setConfirmingDeleteKey] = createSignal('');
  const [listContainer, setListContainer] = createSignal<HTMLElement>();
  const elements: { searchInput?: HTMLInputElement; sentinel?: HTMLDivElement } = {};
  let scrollTicking = false;
  let paginationResetKey = '';
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let confirmDeleteTimer: ReturnType<typeof setTimeout> | undefined;

  const filteredModels = createMemo(() => {
    const searchTerm = query().trim().toLowerCase();
    return modelList().filter((item) => item.model.toLowerCase().includes(searchTerm));
  });
  const visibleModels = createMemo(() => filteredModels().slice(0, displayLimit()));
  const modelTestKey = (target: ModelTestTarget) => `${target.provider_id}:${target.model}`;
  const visibleKeys = createMemo(() => visibleModels().map(modelTestKey));
  const selectedKeysSet = createMemo(() => new Set(selectedModelKeys()));
  const selectedVisibleCount = createMemo(() => visibleKeys().filter((key) => selectedKeysSet().has(key)).length);
  const allVisibleSelected = createMemo(() => visibleKeys().length > 0 && selectedVisibleCount() === visibleKeys().length);
  const selectedPendingCount = createMemo(() => modelList().filter((target) => selectedKeysSet().has(modelTestKey(target)) && modelTestStates()[modelTestKey(target)]?.phase === 'pending').length);
  const selectedTestableCount = createMemo(() => selectedModelKeys().length - selectedPendingCount());

  function pruneRemovedModels(currentModels: ModelTestTarget[]): void {
    const allowedKeys = new Set(currentModels.map(modelTestKey));
    setSelectedModelKeys((current) => current.filter((key) => allowedKeys.has(key)));
    setModelTestStates((current) => Object.fromEntries(Object.entries(current).filter(([key]) => allowedKeys.has(key))));
  }

  createEffect(() => {
    const list = modelList();
    const key = `${query()}|${list.map(modelTestKey).join(',')}`;
    if (paginationResetKey !== key) {
      paginationResetKey = key;
      setDisplayLimit(PAGE_SIZE);
    }
    untrack(() => pruneRemovedModels(list));
  });

  createEffect(() => {
    if (displayLimit() >= filteredModels().length) return;
    const node = elements.sentinel;
    const root = listContainer();
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) loadMore();
    }, { root, rootMargin: '350px' });
    observer.observe(node);
    onCleanup(() => observer.disconnect());
  });

  onCleanup(() => {
    if (copyTimer) clearTimeout(copyTimer);
    if (confirmDeleteTimer) clearTimeout(confirmDeleteTimer);
  });

  function loadMore(): void {
    if (displayLimit() < filteredModels().length) setDisplayLimit(Math.min(displayLimit() + PAGE_STEP, filteredModels().length));
  }

  function handleScroll(event: Event): void {
    if (scrollTicking) return;
    scrollTicking = true;
    requestAnimationFrame(() => {
      scrollTicking = false;
      const target = event.target as HTMLElement | null;
      if (target && target.scrollTop + target.clientHeight >= target.scrollHeight - 350) loadMore();
    });
  }

  function toggleModel(target: ModelTestTarget, selected: boolean): void {
    const key = modelTestKey(target);
    setSelectedModelKeys((current) => selected ? [...new Set([...current, key])] : current.filter((item) => item !== key));
  }

  function toggleVisibleModels(selected: boolean): void {
    const visible = new Set(visibleKeys());
    setSelectedModelKeys((current) => selected ? [...new Set([...current, ...visible])] : current.filter((key) => !visible.has(key)));
  }

  function showToast(tone: ModelTestToast['tone'], title: string, message: string): void {
    setToast({ tone, title, message });
  }

  async function testModels(requestedTargets: ModelTestTarget[]): Promise<void> {
    const uniqueTargets = [...new Map(requestedTargets.map((target) => [modelTestKey(target), target])).values()];
    const pendingTargets = uniqueTargets.filter((target) => modelTestStates()[modelTestKey(target)]?.phase !== 'pending');
    if (!pendingTargets.length) return;
    setModelTestStates((current) => ({
      ...current,
      ...Object.fromEntries(pendingTargets.map((target) => [modelTestKey(target), { ...target, test_passed: false, latency_ms: 0, phase: 'pending' as const }])),
    }));

    const outcomes: ModelTestResult[] = [];
    for (let offset = 0; offset < pendingTargets.length; offset += 32) {
      const batch = pendingTargets.slice(offset, offset + 32);
      try {
        const response = await modelTestApi.testModels(batch);
        const byKey = new Map(response.results.map((result) => [modelTestKey(result), result]));
        setModelTestStates((current) => {
          const next = { ...current };
          for (const target of batch) {
            const result = byKey.get(modelTestKey(target)) ?? { ...target, test_passed: false, status: null, latency_ms: 0, message: props.tr('No test result was returned for this model.') };
            outcomes.push(result);
            next[modelTestKey(target)] = { ...result, phase: result.test_passed ? 'passed' : 'failed' };
          }
          return next;
        });
      } catch (error) {
        const message = localizedError(error, 'Could not test models.', props.tr);
        setModelTestStates((current) => {
          const next = { ...current };
          for (const target of batch) {
            const result: ModelTestResult = { ...target, test_passed: false, status: null, latency_ms: 0, message };
            outcomes.push(result);
            next[modelTestKey(target)] = { ...result, phase: 'failed' };
          }
          return next;
        });
      }
    }

    const passed = outcomes.filter((result) => result.test_passed).length;
    const failed = outcomes.length - passed;
    if (outcomes.length === 1) {
      const [result] = outcomes;
      const details = [props.tr('Tested in {duration} ms', { duration: result.latency_ms }), result.status != null ? props.tr('HTTP {status}', { status: result.status }) : '', result.message ?? '', result.provider_response_body ?? ''].filter(Boolean).join(' · ');
      showToast(result.test_passed ? 'success' : 'error', props.tr(result.test_passed ? 'Model test passed' : 'Model test failed'), `${props.provider.name} · ${result.model}${details ? ` · ${details}` : ''}`);
      return;
    }
    const failures = outcomes.filter((result) => !result.test_passed).slice(0, 2);
    const failureDetails = failures.map((result) => `${props.provider.name} · ${result.model}${result.status != null ? ` (${result.status})` : ''}`).join('; ');
    const summary = props.tr('{passed} passed, {failed} failed out of {count} models.', { passed, failed, count: outcomes.length });
    showToast(failed ? 'error' : 'success', props.tr(failed ? 'Model tests completed with failures' : 'All model tests passed'), failureDetails ? `${summary} ${failureDetails}` : summary);
  }

  function testSelected(): void {
    const selected = new Set(selectedModelKeys());
    void testModels(modelList().filter((target) => selected.has(modelTestKey(target))));
  }

  function clearConfirmDeleteTimer(): void {
    if (confirmDeleteTimer) clearTimeout(confirmDeleteTimer);
    confirmDeleteTimer = undefined;
  }

  async function handleDeleteClick(target: ModelTestTarget, key: string): Promise<void> {
    if (deletingModelKey()) return;
    if (confirmingDeleteKey() !== key) {
      clearConfirmDeleteTimer();
      setConfirmingDeleteKey(key);
      confirmDeleteTimer = setTimeout(() => {
        if (confirmingDeleteKey() === key) setConfirmingDeleteKey('');
      }, 3500);
      return;
    }
    clearConfirmDeleteTimer();
    setConfirmingDeleteKey('');
    setDeletingModelKey(key);
    try {
      await props.onDeleteModel(target.model);
      showToast('success', props.tr('Model deleted.'), target.model);
    } catch (error) {
      showToast('error', props.tr('Could not delete model.'), localizedError(error, 'Could not delete model.', props.tr));
    } finally {
      if (deletingModelKey() === key) setDeletingModelKey('');
    }
  }

  async function copyModelId(modelName: string, key: string): Promise<void> {
    const formatted = `${modelPrefix()}/${modelName}`;
    try {
      if (!(await copyText(formatted))) throw new Error('clipboard unavailable');
      setCopiedModelKey(key);
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { if (copiedModelKey() === key) setCopiedModelKey(''); }, 2000);
    } catch {
      showToast('error', props.tr('Could not copy model ID.'), formatted);
    }
  }

  function clearSearch(): void {
    setQuery('');
    elements.searchInput?.focus();
  }

  function highlighted(value: string): Array<{ text: string; match: boolean }> {
    const term = query().trim().toLowerCase();
    if (!term) return [{ text: value, match: false }];
    const parts: Array<{ text: string; match: boolean }> = [];
    const haystack = value.toLowerCase();
    let cursor = 0;
    while (cursor < value.length) {
      const found = haystack.indexOf(term, cursor);
      if (found < 0) break;
      if (found > cursor) parts.push({ text: value.slice(cursor, found), match: false });
      parts.push({ text: value.slice(found, found + term.length), match: true });
      cursor = found + term.length;
    }
    if (cursor < value.length) parts.push({ text: value.slice(cursor), match: false });
    return parts;
  }

  return {
    modelList,
    manualModelSet,
    modelPrefix,
    query,
    setQuery,
    modelTestStates,
    selectedModelKeys,
    setSelectedModelKeys,
    displayLimit,
    setDisplayLimit,
    toast,
    setToast,
    copiedModelKey,
    deletingModelKey,
    confirmingDeleteKey,
    setListContainer,
    elements,
    filteredModels,
    visibleModels,
    modelTestKey,
    selectedKeysSet,
    selectedVisibleCount,
    allVisibleSelected,
    selectedTestableCount,
    handleScroll,
    toggleModel,
    toggleVisibleModels,
    testModels,
    testSelected,
    handleDeleteClick,
    copyModelId,
    clearSearch,
    highlighted,
  };
}
