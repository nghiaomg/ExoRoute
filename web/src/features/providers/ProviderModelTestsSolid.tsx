import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack } from 'solid-js';
import { AlertTriangle, Check, CheckCircle2, Copy, LoaderCircle, Search, Timer, Trash2, X, Zap } from 'lucide-solid';
import CheckboxSolid from '../../components/ui/CheckboxSolid';
import { modelTestApi } from '../../lib/api';
import { copyText } from '../../lib/clipboard';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import { modelLogoSrc } from '../../lib/model-logo';
import type { ModelTestResult, ModelTestTarget, Provider } from '../../lib/types';

type ModelTestView = ModelTestResult & { phase: 'pending' | 'passed' | 'failed' };
interface ModelTestToast { tone: 'success' | 'error'; title: string; message: string }

export interface ProviderModelTestsSolidProps {
  provider: Provider;
  models: ModelTestTarget[];
  manualModels?: string[];
  tr: Translate;
  onDeleteModel: (model: string) => Promise<void>;
}

const iconButton = 'inline-grid size-[26px] shrink-0 place-items-center rounded-md border border-[var(--rule)] bg-surface p-0 text-muted transition-colors hover:border-[var(--rule-strong)] hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
const primaryButton = 'shared-button button-control button-primary primary-button button-size-compact';
const textButton = 'shared-button button-control button-text button-size-compact';
const defaultButton = 'shared-button button-control button-secondary secondary-button button-size-compact';
const chip = 'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]';
const AUTO_DISMISS_MS = 7000;
const MESSAGE_LIMIT = 160;

export default function ProviderModelTestsSolid(props: ProviderModelTestsSolidProps) {
  const modelList = createMemo(() => props.models ?? []);
  const manualModelSet = createMemo(() => new Set(props.manualModels ?? []));
  const modelPrefix = () => props.provider.model_prefix || props.provider.id || '';
  const [query, setQuery] = createSignal('');
  const [modelTestStates, setModelTestStates] = createSignal<Record<string, ModelTestView>>({});
  const [selectedModelKeys, setSelectedModelKeys] = createSignal<string[]>([]);
  const [displayLimit, setDisplayLimit] = createSignal(48);
  const [toast, setToast] = createSignal<ModelTestToast | null>(null);
  const [copiedModelKey, setCopiedModelKey] = createSignal('');
  const [deletingModelKey, setDeletingModelKey] = createSignal('');
  const [confirmingDeleteKey, setConfirmingDeleteKey] = createSignal('');
  const [toastExpanded, setToastExpanded] = createSignal(false);
  const [toastPaused, setToastPaused] = createSignal(false);
  const [toastRemaining, setToastRemaining] = createSignal(AUTO_DISMISS_MS);
  const [listContainer, setListContainer] = createSignal<HTMLElement>();
  let searchInput: HTMLInputElement | undefined;
  let sentinel: HTMLDivElement | undefined;
  let scrollTicking = false;
  let paginationResetKey = '';
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let confirmDeleteTimer: ReturnType<typeof setTimeout> | undefined;
  let toastDeadline = 0;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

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
      setDisplayLimit(48);
    }
    untrack(() => pruneRemovedModels(list));
  });

  createEffect(() => {
    const currentToast = toast();
    setToastExpanded(false);
    setToastRemaining(AUTO_DISMISS_MS);
    setToastPaused(false);
    if (!currentToast) return;
    toastDeadline = Date.now() + AUTO_DISMISS_MS;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastTimer = undefined; setToast(null); }, AUTO_DISMISS_MS);
    onCleanup(() => { if (toastTimer) clearTimeout(toastTimer); toastTimer = undefined; });
  });

  createEffect(() => {
    if (displayLimit() >= filteredModels().length) return;
    const node = sentinel;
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
    if (toastTimer) clearTimeout(toastTimer);
  });

  function loadMore(): void {
    if (displayLimit() < filteredModels().length) setDisplayLimit(Math.min(displayLimit() + 36, filteredModels().length));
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
    searchInput?.focus();
  }

  function pauseToast(): void {
    if (toastPaused() || !toast()) return;
    setToastPaused(true);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = undefined;
    setToastRemaining(Math.max(0, toastDeadline - Date.now()));
  }

  function resumeToast(): void {
    if (!toastPaused() || !toast()) return;
    setToastPaused(false);
    toastDeadline = Date.now() + toastRemaining();
    toastTimer = setTimeout(() => { toastTimer = undefined; setToast(null); }, toastRemaining());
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

  return (
    <>
      <div class="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <label class="flex min-w-0 items-center gap-2 rounded-lg border border-[var(--rule)] bg-surface-sunken px-3 text-muted focus-within:border-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--focus-ring)]">
          <Search size={16} class="shrink-0" />
          <input ref={searchInput} value={query()} onInput={(event) => setQuery(event.currentTarget.value)} class="h-10 min-w-0 flex-1 appearance-none rounded-none border-0 bg-transparent p-0 text-sm text-ink shadow-none outline-none! placeholder:text-muted" placeholder={props.tr('Search saved models')} aria-label={props.tr('Search saved models')} />
        </label>
        <div class="flex min-h-8 flex-wrap items-center gap-2 text-xs text-muted">
          <Show when={query().trim()} fallback={<span>{modelList().length} {props.tr('saved models')}</span>}>
            <span>{filteredModels().length} / {modelList().length} {props.tr('saved models')}</span>
            <button class={iconButton} type="button" aria-label={props.tr('Clear filters')} title={props.tr('Clear filters')} onClick={clearSearch}><X size={14} /></button>
          </Show>
        </div>
      </div>

      <Show when={filteredModels().length > 0} fallback={<section class="grid justify-items-center gap-2 rounded-xl border border-dashed border-[var(--rule-strong)] bg-surface-sunken px-4 py-8 text-center"><span class="grid size-11 place-items-center rounded-full bg-accent/10 text-accent"><Search size={21} /></span><h3 class="m-0 text-sm font-semibold text-ink">{props.tr('No matching models')}</h3><p class="m-0 max-w-sm text-xs leading-normal text-muted">{props.tr('Try a different search, or clear the filter.')}</p></section>}>
        <div class="flex flex-wrap items-center justify-between gap-2 py-1">
          <CheckboxSolid checked={selectedVisibleCount() === 0 ? false : allVisibleSelected() ? true : 'indeterminate'} disabled={deletingModelKey() !== ''} label={props.tr('Select all visible models')} description="" className="text-xs" ariaLabel="" onCheckedChange={(checked) => toggleVisibleModels(checked === true)} />
          <Show when={selectedModelKeys().length > 0}>
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs text-muted">{props.tr('{count} selected', { count: selectedModelKeys().length })}</span>
              <button class={primaryButton} type="button" disabled={selectedTestableCount() === 0} onClick={testSelected}><Zap size={13} /><span>{props.tr('Test selected ({count})', { count: selectedModelKeys().length })}</span></button>
              <button class={textButton} type="button" onClick={() => setSelectedModelKeys([])}>{props.tr('Clear selection')}</button>
            </div>
          </Show>
        </div>
        <div ref={setListContainer} class="@container max-h-[560px] min-w-0 overflow-auto overscroll-contain p-1" onScroll={handleScroll}>
          <div class="grid grid-cols-1 gap-3 @min-[26rem]:grid-cols-2 @min-[35rem]:grid-cols-3 @min-[42rem]:grid-cols-4">
            <For each={visibleModels()}>{(model) => {
              const key = modelTestKey(model);
              const modelName = () => model.model.split('/').pop() || model.model;
              const logo = () => modelLogoSrc(modelName()) ?? modelLogoSrc(model.model);
              const testState = () => modelTestStates()[key];
              const isConfirming = () => confirmingDeleteKey() === key;
              const isDeleting = () => deletingModelKey() === key;
              const formattedId = () => `${modelPrefix()}/${model.model}`;
              return (
                <article class={`grid min-w-0 grid-rows-[auto_1fr_auto] gap-3 rounded-lg border p-3 transition-colors ${selectedKeysSet().has(key) ? 'border-accent bg-accent-tint/40' : 'border-[var(--rule)] bg-surface hover:border-[var(--rule-strong)]'}`}>
                  <div class="flex items-start justify-between gap-2">
                    <CheckboxSolid checked={selectedKeysSet().has(key)} disabled={deletingModelKey() !== ''} label="" description="" className="mt-0.5" ariaLabel={props.tr('Select {model} from {provider}', { model: model.model, provider: props.provider.name })} onCheckedChange={(checked) => toggleModel(model, checked === true)} />
                    <div class="flex flex-wrap items-center justify-end gap-1">
                      <button type="button" class={iconButton} title={copiedModelKey() === key ? props.tr('Model ID copied') : props.tr('Copy {format}', { format: formattedId() })} aria-label={copiedModelKey() === key ? props.tr('Model ID copied') : props.tr('Copy {format}', { format: formattedId() })} onClick={(event) => { event.stopPropagation(); void copyModelId(model.model, key); }}>{copiedModelKey() === key ? <Check size={13} class="text-ok" /> : <Copy size={13} />}</button>
                      <button type="button" class={`${iconButton} hover:border-fail/35 hover:bg-fail/10 hover:text-fail`} classList={{ 'danger-confirm': isConfirming() }} disabled={deletingModelKey() !== '' || testState()?.phase === 'pending'} title={isConfirming() ? props.tr('Click again to delete “{model}”', { model: model.model }) : props.tr('Delete model “{model}”', { model: model.model })} aria-label={isConfirming() ? props.tr('Click again to delete “{model}”', { model: model.model }) : props.tr('Delete model “{model}”', { model: model.model })} onClick={(event) => { event.stopPropagation(); void handleDeleteClick(model, key); }}>{isDeleting() ? <LoaderCircle size={13} class="animate-spin" /> : isConfirming() ? <Check size={14} /> : <Trash2 size={14} />}</button>
                    </div>
                  </div>
                  <div class="flex min-w-0 items-start gap-2.5">
                    <span class="grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--rule)] bg-surface-sunken text-xs font-semibold text-muted" aria-hidden="true">{logo() ? <img src={logo() ?? undefined} class="size-5 object-contain" alt="" loading="lazy" /> : Array.from(modelName().trim()).slice(0, 2).join('').toUpperCase() || '·'}</span>
                    <div class="grid min-w-0 gap-1">
                      <strong class="truncate text-sm font-semibold text-ink" title={model.model}><For each={highlighted(model.model)}>{(part) => part.match ? <mark class="rounded-[3px] bg-accent/20 px-px font-bold text-accent">{part.text}</mark> : part.text}</For></strong>
                      <code class="truncate font-mono text-[11px] text-muted" title={formattedId()}>{formattedId()}</code>
                      <Show when={manualModelSet().has(model.model)}><span class="w-fit rounded-full border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[10px] text-muted">{props.tr('Manual')}</span></Show>
                    </div>
                  </div>
                  <div class="flex flex-wrap items-center gap-2 border-t border-[var(--rule)] pt-2">
                    <button type="button" class={`${defaultButton} gap-1 text-xs`} disabled={testState()?.phase === 'pending'} onClick={() => void testModels([model])}>{testState()?.phase === 'pending' ? <><LoaderCircle size={12} class="animate-spin" /><span>{props.tr('Testing…')}</span></> : <><Zap size={12} /><span>{props.tr('Test')}</span></>}</button>
                    <Show when={testState()?.phase === 'passed'} fallback={<Show when={testState()?.phase === 'failed'} fallback={<span class="inline-flex items-center gap-1 text-[11px] text-muted"><i class="size-1.5 rounded-full bg-ok" />{props.tr('Available')}</span>}>
                      <span class={`${chip} border-fail/30 bg-fail/10 text-fail`} title={[testState()?.message ?? '', testState()?.provider_response_body ?? ''].filter(Boolean).join(' · ')}><X size={11} /><span>{testState()?.status != null ? `HTTP ${testState()?.status}` : props.tr('Test failed')}</span></span>
                    </Show>}>
                      <span class={`${chip} border-ok/30 bg-ok/10 text-ok`} title={testState()?.message ?? ''}><Timer size={11} class="latency-icon text-ok" /><span>{testState()?.latency_ms ?? 0}ms</span></span>
                    </Show>
                  </div>
                </article>
              );
            }}</For>
          </div>
          <Show when={displayLimit() < filteredModels().length}>
            <div ref={sentinel} class="flex flex-wrap items-center justify-center gap-2 py-3 text-xs text-muted"><LoaderCircle size={14} class="animate-spin" /><span>{props.tr('Showing {count} of {total} models', { count: visibleModels().length, total: filteredModels().length })}</span><button type="button" class={defaultButton} onClick={() => setDisplayLimit(filteredModels().length)}>{props.tr('Show all')}</button></div>
          </Show>
        </div>
      </Show>

      <Show when={toast()}>{(current) => {
        const dismiss = () => setToast(null);
        return <div class={`fixed right-5 top-5 z-[9999] flex w-[min(400px,calc(100vw-32px))] items-start gap-2.5 rounded-md border border-[var(--rule)] border-l-4 bg-surface px-4 py-3 text-sm leading-relaxed text-ink shadow-lg max-sm:left-3 max-sm:right-3 max-sm:top-3 max-sm:w-auto max-sm:px-3 ${current().tone === 'success' ? 'border-l-ok' : 'border-l-fail'}`} role={current().tone === 'error' ? 'alert' : 'status'} aria-live={current().tone === 'error' ? 'assertive' : 'polite'} aria-atomic="true" onMouseEnter={pauseToast} onMouseLeave={resumeToast} onFocusIn={pauseToast} onFocusOut={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) resumeToast(); }}><span class={`mt-px shrink-0 ${current().tone === 'success' ? 'text-ok' : 'text-fail'}`} aria-hidden="true">{current().tone === 'success' ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}</span><div class="grid min-w-0 flex-1 gap-1"><strong class="text-sm font-semibold [overflow-wrap:anywhere]">{current().title}</strong><small class={`text-xs text-muted [overflow-wrap:anywhere] ${!toastExpanded() && current().message.length > MESSAGE_LIMIT ? 'line-clamp-2' : ''}`} title={current().message}>{toastExpanded() || current().message.length <= MESSAGE_LIMIT ? current().message : `${current().message.slice(0, MESSAGE_LIMIT)}…`}</small><Show when={current().message.length > MESSAGE_LIMIT}><button type="button" class="w-fit border-0 bg-transparent p-0 text-xs text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2" onClick={() => setToastExpanded((value) => !value)}>{props.tr(toastExpanded() ? 'Show less' : 'Show all')}</button></Show></div><button class="inline-grid size-[26px] shrink-0 place-items-center rounded-full border border-[var(--rule)] bg-surface-sunken text-muted hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2" aria-label={props.tr('Dismiss notification')} title={props.tr('Dismiss notification')} onClick={dismiss}><X size={14} /></button></div>;
      }}</Show>
    </>
  );
}
