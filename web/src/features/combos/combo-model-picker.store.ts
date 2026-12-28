import { createSignal } from 'solid-js';
import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

export type ComboPickerState = 'idle' | 'loading' | 'ready' | 'empty' | 'error';
export const MODEL_PAGE_SIZE = 50;
const MODEL_SEARCH_DEBOUNCE_MS = 200;
const MIN_MODEL_SEARCH_LENGTH = 2;

export interface ComboModelPickerOptions {
  getProviderId: () => string;
  getValue: () => string;
  isEnabled: () => boolean;
  onSelect: (model: string) => void;
  onActivate?: () => void;
  onDeactivate?: () => void;
  autoSelectSingle?: boolean;
}

export function createComboModelPickerStore(getTr: () => Translate, options: ComboModelPickerOptions) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const [models, setModels] = createSignal<string[]>([]);
  const [hasMore, setHasMore] = createSignal(false);
  const [searchQuery, setSearchQuery] = createSignal('');
  const [pickerState, setPickerState] = createSignal<ComboPickerState>('idle');
  const [error, setError] = createSignal('');
  const [activeProviderId, setActiveProviderId] = createSignal('');
  const [focused, setFocused] = createSignal(false);
  let requestGeneration = 0;
  let controller: AbortController | undefined;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;

  const visibleModels = () => {
    const value = options.getValue();
    return value && !models().includes(value) ? [value, ...models()].slice(0, MODEL_PAGE_SIZE) : models().slice(0, MODEL_PAGE_SIZE);
  };
  const pickerItems = () => visibleModels().map((model) => ({ label: model, value: model }));
  const noOptionsText = () => {
    if (pickerState() === 'empty' && searchQuery()) return translate('No matching saved models.');
    if (pickerState() === 'empty') return translate('No saved models for this provider. Import its model list first.');
    if (pickerState() === 'idle' && searchQuery().length === 1) return translate('Type at least 2 characters to search saved models.');
    if (pickerState() === 'idle') return translate('Focus this field to load saved models.');
    if (pickerState() === 'error') return error();
    return translate('Loading saved models…');
  };

  function cancelPending(): void {
    requestGeneration += 1;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = undefined;
    controller?.abort();
    controller = undefined;
  }

  function clearCatalog(): void {
    cancelPending();
    setModels([]); setHasMore(false); setError(''); setPickerState('idle');
  }

  async function loadModels(providerId: string, query: string): Promise<void> {
    if (!options.isEnabled() || !focused() || !providerId || options.getProviderId() !== providerId) return;
    cancelPending();
    const generation = requestGeneration;
    const requestController = new AbortController();
    controller = requestController;
    setPickerState('loading'); setError('');
    try {
      const catalog = await providerApi.searchProviderModels(providerId, { limit: MODEL_PAGE_SIZE, q: query, signal: requestController.signal });
      if (generation !== requestGeneration || controller !== requestController || !options.isEnabled() || !focused() || options.getProviderId() !== providerId) return;
      const rows = Array.isArray(catalog?.models) ? catalog.models.slice(0, MODEL_PAGE_SIZE) : [];
      setModels(rows); setHasMore(catalog?.has_more === true); setPickerState(rows.length ? 'ready' : 'empty');
      if (options.autoSelectSingle && !query && !catalog?.has_more && rows.length === 1 && !options.getValue()) options.onSelect(rows[0]);
    } catch (cause) {
      if (generation !== requestGeneration || controller !== requestController || !options.isEnabled() || !focused() || options.getProviderId() !== providerId) return;
      setPickerState('error'); setError(localizedError(cause, 'Could not load model catalog.', translate));
    } finally {
      if (controller === requestController) controller = undefined;
    }
  }

  function handleSearch(value: string): void {
    const query = value.trim();
    if (query === searchQuery() && (pickerState() === 'loading' || pickerState() === 'ready' || pickerState() === 'empty')) return;
    setSearchQuery(query); cancelPending(); setModels([]); setHasMore(false); setError('');
    const providerId = options.getProviderId();
    if (!providerId || !options.isEnabled() || !focused()) { setPickerState('idle'); return; }
    if (query.length > 0 && query.length < MIN_MODEL_SEARCH_LENGTH) { setPickerState('idle'); return; }
    setPickerState('loading');
    searchTimer = setTimeout(() => { searchTimer = undefined; void loadModels(providerId, query); }, MODEL_SEARCH_DEBOUNCE_MS);
  }

  function handleValueChange(model: string): void { setSearchQuery(''); options.onSelect(model); }
  function activate(): void {
    const providerId = options.getProviderId();
    if (focused()) {
      if (providerId && providerId !== activeProviderId()) {
        setActiveProviderId(providerId); setSearchQuery(''); clearCatalog();
        void loadModels(providerId, '');
      }
      return;
    }
    setFocused(true); options.onActivate?.();
    setActiveProviderId(providerId); setSearchQuery(''); clearCatalog();
    if (providerId) void loadModels(providerId, '');
  }
  function deactivate(): void {
    if (!focused()) return;
    setFocused(false); setActiveProviderId(''); clearCatalog(); options.onDeactivate?.();
  }
  function handleFocusIn(): void { activate(); }
  function handleFocusOut(event: FocusEvent): void {
    if (!focused()) return;
    const next = event.relatedTarget as Node | null;
    if (next && (event.currentTarget as HTMLElement).contains(next)) return;
    deactivate();
  }
  function retry(): void {
    const providerId = options.getProviderId();
    if (!providerId || searchQuery().length === 1) return;
    const query = searchQuery(); setFocused(true); setActiveProviderId(providerId); options.onActivate?.();
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { searchTimer = undefined; void loadModels(providerId, query); }, 0);
  }
  function dispose(): void { cancelPending(); if (focused()) options.onDeactivate?.(); }

  return {
    dispose, handleSearch, handleValueChange, handleFocusIn, handleFocusOut, retry,
    get models() { return models(); }, get hasMore() { return hasMore(); }, get searchQuery() { return searchQuery(); },
    get pickerState() { return pickerState(); }, get error() { return error(); }, get focused() { return focused(); },
    get pickerItems() { return pickerItems(); }, get noOptionsText() { return noOptionsText(); },
  };
}

export type ComboModelPickerStore = ReturnType<typeof createComboModelPickerStore>;
