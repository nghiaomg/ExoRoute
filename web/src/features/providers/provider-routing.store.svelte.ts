import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { OpenRouterProviderRouting, Provider, ProviderModelRoutingEntry } from '../../lib/types';

const PAGE_SIZE = 50;
const MAX_SLUGS = 16;
const MAX_SLUG_BYTES = 128;
const SLUG_PATTERN = /^[A-Za-z0-9._:/-]+$/;

interface RoutingDraft { only: string; allowFallbacks: boolean }

function draftForEntry(entry: ProviderModelRoutingEntry): RoutingDraft {
  const saved = entry.provider_routing;
  return {
    only: (saved?.only ?? []).join(', '),
    allowFallbacks: saved?.allow_fallbacks ?? true,
  };
}

export function createProviderRoutingStore(getTr: () => Translate, getProvider: () => Provider) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  let models = $state<ProviderModelRoutingEntry[]>([]);
  let drafts = $state<Record<string, RoutingDraft>>({});
  let pageCursors = $state<Array<string | null>>([null]);
  let nextCursor = $state<string | null>(null);
  let state = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
  let errorMessage = $state('');
  let statusMessage = $state('');
  let rowError = $state('');
  let savingModel = $state('');
  let generation = 0;
  let controller: AbortController | undefined;

  function isCurrent(requestGeneration: number, providerId: string): boolean {
    return requestGeneration === generation && providerId === getProvider().id;
  }

  async function loadPage(cursor: string | null): Promise<void> {
    const providerId = getProvider().id;
    const requestGeneration = ++generation;
    controller?.abort();
    const requestController = new AbortController();
    controller = requestController;
    state = 'loading';
    errorMessage = '';
    statusMessage = '';
    rowError = '';
    try {
      const page = await providerApi.providerModelRouting(providerId, { cursor: cursor ?? undefined, limit: PAGE_SIZE, signal: requestController.signal });
      if (!isCurrent(requestGeneration, providerId)) return;
      models = page.models.slice(0, PAGE_SIZE);
      nextCursor = page.next_cursor ?? null;
      drafts = Object.fromEntries(models.map((entry) => [entry.model, draftForEntry(entry)]));
      state = 'ready';
    } catch (error) {
      if (!isCurrent(requestGeneration, providerId)) return;
      state = 'error';
      errorMessage = localizedError(error, tr('Could not load provider routing.'), tr);
    } finally {
      if (controller === requestController) controller = undefined;
    }
  }

  function draft(model: string): RoutingDraft {
    return drafts[model] ?? { only: '', allowFallbacks: true };
  }

  function changeOnly(model: string, value: string): void {
    drafts = { ...drafts, [model]: { ...draft(model), only: value } };
    statusMessage = '';
    rowError = '';
  }

  function changeFallbacks(model: string, value: boolean): void {
    drafts = { ...drafts, [model]: { ...draft(model), allowFallbacks: value } };
    statusMessage = '';
    rowError = '';
  }

  function isDirty(entry: ProviderModelRoutingEntry): boolean {
    const current = draft(entry.model);
    const saved = draftForEntry(entry);
    return current.only !== saved.only || current.allowFallbacks !== saved.allowFallbacks;
  }

  function parseSlugs(value: string, model: string): string[] | null {
    const slugs = value.split(',').map((entry) => entry.trim()).filter(Boolean);
    if (slugs.length > MAX_SLUGS || slugs.some((slug) => !slug || new TextEncoder().encode(slug).length > MAX_SLUG_BYTES || !SLUG_PATTERN.test(slug))) {
      rowError = `${model}: ${tr('Provider slugs (comma separated)')}`;
      return null;
    }
    return slugs;
  }

  async function save(entry: ProviderModelRoutingEntry): Promise<void> {
    if (savingModel) return;
    const current = draft(entry.model);
    const only = parseSlugs(current.only, entry.model);
    if (!only) return;
    const providerId = getProvider().id;
    const requestGeneration = generation;
    const config: OpenRouterProviderRouting = {
      ...(entry.provider_routing ?? {}),
      only,
      allow_fallbacks: current.allowFallbacks,
    };
    savingModel = entry.model;
    statusMessage = '';
    rowError = '';
    try {
      await providerApi.updateProviderModelProviderRouting(providerId, entry.model, config);
      if (!isCurrent(requestGeneration, providerId)) return;
      const message = tr('Provider routing saved.');
      await loadPage(pageCursors[pageCursors.length - 1] ?? null);
      if (isCurrent(requestGeneration, providerId)) statusMessage = message;
    } catch (error) {
      if (!isCurrent(requestGeneration, providerId)) return;
      rowError = localizedError(error, tr('Could not save provider routing.'), tr);
    } finally {
      savingModel = '';
    }
  }

  async function clear(entry: ProviderModelRoutingEntry): Promise<void> {
    if (savingModel) return;
    const providerId = getProvider().id;
    const requestGeneration = generation;
    savingModel = entry.model;
    rowError = '';
    try {
      await providerApi.updateProviderModelProviderRouting(providerId, entry.model, null);
      if (!isCurrent(requestGeneration, providerId)) return;
      const message = tr('Provider routing saved.');
      await loadPage(pageCursors[pageCursors.length - 1] ?? null);
      if (isCurrent(requestGeneration, providerId)) statusMessage = message;
    } catch (error) {
      if (!isCurrent(requestGeneration, providerId)) return;
      rowError = localizedError(error, tr('Could not save provider routing.'), tr);
    } finally {
      savingModel = '';
    }
  }

  async function nextPage(): Promise<void> {
    if (!nextCursor || state === 'loading' || savingModel) return;
    pageCursors = [...pageCursors, nextCursor];
    await loadPage(nextCursor);
  }

  async function previousPage(): Promise<void> {
    if (pageCursors.length <= 1 || state === 'loading' || savingModel) return;
    const cursor = pageCursors[pageCursors.length - 2] ?? null;
    pageCursors = pageCursors.slice(0, -1);
    await loadPage(cursor);
  }

  function mount(): () => void {
    void loadPage(null);
    return dispose;
  }

  function dispose(): void {
    generation += 1;
    controller?.abort();
    controller = undefined;
  }

  return {
    mount, dispose, loadPage, draft, changeOnly, changeFallbacks, isDirty, save, clear, nextPage, previousPage,
    get models() { return models; },
    get state() { return state; },
    get errorMessage() { return errorMessage; },
    get statusMessage() { return statusMessage; },
    get rowError() { return rowError; },
    get savingModel() { return savingModel; },
    get nextCursor() { return nextCursor; },
    get pageCursors() { return pageCursors; },
  };
}

export type ProviderRoutingStore = ReturnType<typeof createProviderRoutingStore>;
