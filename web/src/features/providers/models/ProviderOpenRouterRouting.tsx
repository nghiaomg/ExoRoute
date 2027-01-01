import SelectOptions from '../../../components/ui/SelectOptions';
import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import { LoaderCircle, RefreshCw, Save, X } from 'lucide-solid';
import { providerApi } from '../../../lib/api';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import type { Provider, ProviderModelRoutingEntry } from '../../../lib/types';
import { compactTextButton } from '../../../components/ui/button-classes';
import {
  fallbackChoiceFrom,
  fallbackValueFrom,
  formatUpstreamProviders,
  parseUpstreamProviders,
  upstreamProvidersProblem,
  type OpenRouterFallbackChoice,
} from './openrouter-routing';

const ROUTING_PAGE_SIZE = 50;
const compactButton = `${compactTextButton} gap-[7px] text-caption`;
const tableHead = 'eyebrow border-b border-rule px-3 py-2 text-left';
const tableCell = 'border-b border-rule px-3 py-2 align-middle text-xs';

interface Draft {
  only: string;
  fallback: OpenRouterFallbackChoice;
}

export interface ProviderOpenRouterRoutingSolidProps {
  provider: Provider;
  tr: Translate;
}

export default function ProviderOpenRouterRoutingSolid(props: ProviderOpenRouterRoutingSolidProps) {
  const [models, setModels] = createSignal<ProviderModelRoutingEntry[]>([]);
  const [drafts, setDrafts] = createSignal<Record<string, Draft>>({});
  const [pageCursors, setPageCursors] = createSignal<Array<string | null>>([null]);
  const [nextCursor, setNextCursor] = createSignal<string | null>(null);
  const [loadState, setLoadState] = createSignal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = createSignal('');
  const [statusMessage, setStatusMessage] = createSignal('');
  const [rowError, setRowError] = createSignal('');
  const [savingModel, setSavingModel] = createSignal('');
  let loadedProviderId = '';
  let generation = 0;

  const isOpenRouter = createMemo(() => props.provider.adapter_id === 'openrouter');
  const fallbackOptions = createMemo(() => [
    { label: props.tr('Use OpenRouter default'), value: 'default' },
    { label: props.tr('Allow fallbacks'), value: 'allow' },
    { label: props.tr('Do not allow fallbacks'), value: 'deny' },
  ]);

  function draftFor(entry: ProviderModelRoutingEntry): Draft {
    return drafts()[entry.model] ?? {
      only: formatUpstreamProviders(entry.openrouter_only),
      fallback: fallbackChoiceFrom(entry.openrouter_allow_fallbacks),
    };
  }

  function changeDraft(entry: ProviderModelRoutingEntry, patch: Partial<Draft>): void {
    setDrafts((current) => ({ ...current, [entry.model]: { ...draftFor(entry), ...patch } }));
    setStatusMessage('');
    setRowError('');
  }

  function isDirty(entry: ProviderModelRoutingEntry): boolean {
    const draft = draftFor(entry);
    return draft.only !== formatUpstreamProviders(entry.openrouter_only)
      || draft.fallback !== fallbackChoiceFrom(entry.openrouter_allow_fallbacks);
  }

  function problemMessage(problem: ReturnType<typeof upstreamProvidersProblem>): string {
    if (problem === 'too_many') return props.tr('Use up to 32 upstream providers.');
    if (problem === 'invalid_slug') return props.tr('Upstream provider names may use only letters, digits, /, -, _ and .');
    return '';
  }

  async function loadPage(cursor: string | null): Promise<void> {
    const providerId = props.provider.id;
    const requestGeneration = ++generation;
    setLoadState('loading');
    setErrorMessage('');
    setStatusMessage('');
    setRowError('');
    try {
      const page = await providerApi.providerModelRouting(providerId, { cursor: cursor ?? undefined, limit: ROUTING_PAGE_SIZE });
      if (requestGeneration !== generation || props.provider.id !== providerId) return;
      const rows = page.models.slice(0, ROUTING_PAGE_SIZE);
      setModels(rows);
      setNextCursor(page.next_cursor ?? null);
      setDrafts({});
      setLoadState('ready');
    } catch (error) {
      if (requestGeneration !== generation || props.provider.id !== providerId) return;
      setLoadState('error');
      setErrorMessage(localizedError(error, 'Could not load model routing.', props.tr));
    }
  }

  async function save(entry: ProviderModelRoutingEntry, only: string[], fallback: OpenRouterFallbackChoice): Promise<void> {
    if (savingModel()) return;
    const problem = upstreamProvidersProblem(only);
    if (problem) {
      setRowError(problemMessage(problem));
      return;
    }
    const providerId = props.provider.id;
    const requestGeneration = generation;
    setSavingModel(entry.model);
    setRowError('');
    setStatusMessage('');
    try {
      const saved = await providerApi.updateOpenRouterRouting(providerId, entry.model, only, fallbackValueFrom(fallback));
      if (requestGeneration !== generation || props.provider.id !== providerId) return;
      setModels((current) => current.map((row) => row.model === entry.model
        ? { ...row, openrouter_only: saved.only, openrouter_allow_fallbacks: saved.allow_fallbacks }
        : row));
      setDrafts((current) => {
        const next = { ...current };
        delete next[entry.model];
        return next;
      });
      setStatusMessage(only.length === 0 && saved.allow_fallbacks === null
        ? props.tr('OpenRouter routing cleared.')
        : props.tr('OpenRouter routing saved.'));
    } catch (error) {
      if (requestGeneration !== generation || props.provider.id !== providerId) return;
      setRowError(localizedError(error, 'Could not update OpenRouter routing.', props.tr));
    } finally {
      setSavingModel('');
    }
  }

  createEffect(() => {
    if (isOpenRouter() && loadedProviderId !== props.provider.id) {
      loadedProviderId = props.provider.id;
      setPageCursors([null]);
      setModels([]);
      void loadPage(null);
    } else if (!isOpenRouter() && loadedProviderId) {
      generation += 1;
      loadedProviderId = '';
      setModels([]);
      setDrafts({});
      setLoadState('idle');
    }
  });

  async function nextPage(): Promise<void> {
    const cursor = nextCursor();
    if (!cursor || loadState() === 'loading') return;
    setPageCursors((current) => [...current, cursor]);
    await loadPage(cursor);
  }

  async function previousPage(): Promise<void> {
    if (pageCursors().length <= 1 || loadState() === 'loading') return;
    const previous = pageCursors()[pageCursors().length - 2] ?? null;
    setPageCursors((current) => current.slice(0, -1));
    await loadPage(previous);
  }

  return (
    <Show when={isOpenRouter()}>
      <section class="grid min-w-0 gap-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0">
            <h3 class="text-sm font-semibold text-ink">{props.tr('OpenRouter routing')}</h3>
            <p class="mt-0.5 text-xs leading-normal text-muted">{props.tr('Limit which upstream providers serve each model and whether OpenRouter may fall back to others. Empty values leave OpenRouter in control.')}</p>
          </div>
          <button class={compactButton} type="button" disabled={loadState() === 'loading' || Boolean(savingModel())} onClick={() => void loadPage(pageCursors()[pageCursors().length - 1] ?? null)}>
            <RefreshCw size={14} aria-hidden="true" />{props.tr('Refresh routes')}
          </button>
        </div>
        <Show when={errorMessage()}><div class="flex flex-wrap items-center gap-2 rounded-lg border border-fail/35 bg-fail/10 px-3 py-2 text-xs text-fail" role="alert">{errorMessage()}</div></Show>
        <Show when={statusMessage()}><p class="text-xs text-ok" role="status">{statusMessage()}</p></Show>
        <Show when={rowError()}><p class="text-xs text-fail" role="alert">{rowError()}</p></Show>
        <Show when={loadState() === 'loading' && models().length === 0}><div class="flex items-center gap-2 text-xs text-muted"><LoaderCircle size={15} class="animate-spin" aria-hidden="true" />{props.tr('Loading routes…')}</div></Show>
        <Show when={loadState() === 'ready' && models().length === 0}><div class="rounded-lg border border-dashed border-rule-strong bg-surface-sunken p-4 text-center text-xs text-muted">{props.tr('No saved models are available for OpenRouter routing.')}</div></Show>
        <Show when={models().length > 0}>
          <div class="overflow-x-auto rounded-lg border border-rule" role="region" aria-label={props.tr('OpenRouter routing')}>
            <table class="w-full min-w-170 border-collapse text-xs">
              <thead><tr><th class={tableHead}>{props.tr('Model')}</th><th class={tableHead}>{props.tr('Upstream providers')}</th><th class={tableHead}>{props.tr('Fallbacks')}</th><th class={tableHead}>{props.tr('Actions')}</th></tr></thead>
              <tbody><For each={models()}>{(entry) => {
                const draft = () => draftFor(entry);
                const slug = () => entry.model.replace(/[^a-zA-Z0-9_-]/g, '-');
                return <tr>
                  <td class={tableCell}><code class="font-mono text-caption text-ink">{entry.model}</code></td>
                  <td class={tableCell}>
                    <input
                      id={`openrouter-only-${slug()}`}
                      class="w-full min-w-56 rounded-control border border-rule bg-surface px-2 py-1 text-xs text-ink"
                      type="text"
                      aria-label={props.tr('Upstream providers for {model}', { model: entry.model })}
                      placeholder={props.tr('For example deepinfra/fp4, together')}
                      value={draft().only}
                      disabled={Boolean(savingModel())}
                      onInput={(event) => changeDraft(entry, { only: event.currentTarget.value })}
                    />
                  </td>
                  <td class={tableCell}>
                    <SelectOptions id={`openrouter-fallback-${slug()}`} class="w-full" display={{ ariaLabel: props.tr('Fallbacks for {model}', { model: entry.model }), disabled: Boolean(savingModel()) }} value={draft().fallback} items={fallbackOptions()} onValueChange={(next) => changeDraft(entry, { fallback: next as OpenRouterFallbackChoice })} />
                  </td>
                  <td class={`${tableCell} whitespace-nowrap`}>
                    <div class="flex flex-wrap justify-end gap-1">
                      <button class={compactButton} type="button" disabled={!isDirty(entry) || Boolean(savingModel())} onClick={() => void save(entry, parseUpstreamProviders(draft().only), draft().fallback)}><Save size={14} aria-hidden="true" />{props.tr('Save routing')}</button>
                      <Show when={entry.openrouter_only?.length || entry.openrouter_allow_fallbacks !== null && entry.openrouter_allow_fallbacks !== undefined}>
                        <button class={compactButton} type="button" disabled={Boolean(savingModel())} title={props.tr('Clear routing')} onClick={() => void save(entry, [], 'default')}><X size={14} aria-hidden="true" />{props.tr('Clear routing')}</button>
                      </Show>
                    </div>
                  </td>
                </tr>;
              }}</For></tbody>
            </table>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <button class={compactButton} type="button" disabled={Boolean(savingModel()) || pageCursors().length <= 1 || loadState() === 'loading'} onClick={() => void previousPage()}>{props.tr('Previous')}</button>
            <span>{pageCursors().length}</span>
            <button class={compactButton} type="button" disabled={Boolean(savingModel()) || !nextCursor() || loadState() === 'loading'} onClick={() => void nextPage()}>{props.tr('Next')}</button>
          </div>
        </Show>
      </section>
    </Show>
  );
}
