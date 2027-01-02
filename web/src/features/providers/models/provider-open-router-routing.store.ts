import { createEffect, createMemo, createSignal } from 'solid-js';
import { providerApi } from '../../../lib/api';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import type { Provider, ProviderModelRoutingEntry } from '../../../lib/types';
import {
fallbackChoiceFrom,
fallbackValueFrom,
formatUpstreamProviders, upstreamProvidersProblem,
type OpenRouterFallbackChoice
} from './openrouter-routing';

const ROUTING_PAGE_SIZE = 50;

interface Draft {
  only: string;
  fallback: OpenRouterFallbackChoice;
}

export interface ProviderOpenRouterRoutingSolidProps {
  provider: Provider;
  tr: Translate;
}

export function createProviderOpenRouterRoutingStore(props: ProviderOpenRouterRoutingSolidProps) {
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

  return {
    models,
    pageCursors,
    nextCursor,
    loadState,
    errorMessage,
    statusMessage,
    rowError,
    savingModel,
    isOpenRouter,
    fallbackOptions,
    draftFor,
    changeDraft,
    isDirty,
    loadPage,
    save,
    nextPage,
    previousPage,
  };
}
