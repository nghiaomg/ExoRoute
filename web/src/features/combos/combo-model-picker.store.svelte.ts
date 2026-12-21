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
  let models = $state<string[]>([]);
  let hasMore = $state(false);
  let searchQuery = $state('');
  let pickerState = $state<ComboPickerState>('idle');
  let error = $state('');
  let activeProviderId = $state('');
  let focused = $state(false);
  let requestGeneration = 0;
  let controller: AbortController | undefined;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;

  const visibleModels = $derived.by(() => {
    const value = options.getValue();
    return value && !models.includes(value)
      ? [value, ...models].slice(0, MODEL_PAGE_SIZE)
      : models.slice(0, MODEL_PAGE_SIZE);
  });
  const pickerItems = $derived(visibleModels.map((model) => ({ label: model, value: model })));
  const noOptionsText = $derived(noOptionsMessage());

  function noOptionsMessage(): string {
    if (pickerState === 'empty' && searchQuery) return translate('No matching saved models.');
    if (pickerState === 'empty') return translate('No saved models for this provider. Import its model list first.');
    if (pickerState === 'idle' && searchQuery.length === 1) return translate('Type at least 2 characters to search saved models.');
    if (pickerState === 'idle') return translate('Focus this field to load saved models.');
    if (pickerState === 'error') return error;
    return translate('Loading saved models…');
  }

  $effect(() => {
    if (!options.isEnabled() || !focused) {
      if (activeProviderId || controller || searchTimer || models.length || pickerState !== 'idle') {
        activeProviderId = '';
        clearCatalog();
      }
      return;
    }
    const providerId = options.getProviderId();
    if (providerId === activeProviderId) return;
    activeProviderId = providerId;
    searchQuery = '';
    clearCatalog();
    if (providerId) void loadModels(providerId, '');
  });

  function cancelPending(): void {
    requestGeneration += 1;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = undefined;
    controller?.abort();
    controller = undefined;
  }

  function clearCatalog(): void {
    cancelPending();
    models = [];
    hasMore = false;
    error = '';
    pickerState = 'idle';
  }

  async function loadModels(providerId: string, query: string): Promise<void> {
    if (!options.isEnabled() || !focused || !providerId || options.getProviderId() !== providerId) return;
    cancelPending();
    const generation = requestGeneration;
    const requestController = new AbortController();
    controller = requestController;
    pickerState = 'loading';
    error = '';
    try {
      const catalog = await providerApi.searchProviderModels(providerId, {
        limit: MODEL_PAGE_SIZE,
        q: query,
        signal: requestController.signal,
      });
      if (generation !== requestGeneration || controller !== requestController || !options.isEnabled() || !focused || options.getProviderId() !== providerId) return;
      models = Array.isArray(catalog?.models) ? catalog.models.slice(0, MODEL_PAGE_SIZE) : [];
      hasMore = catalog?.has_more === true;
      pickerState = models.length ? 'ready' : 'empty';
      if (options.autoSelectSingle && !query && !hasMore && models.length === 1 && !options.getValue()) {
        options.onSelect(models[0]);
      }
    } catch (cause) {
      if (generation !== requestGeneration || controller !== requestController || !options.isEnabled() || !focused || options.getProviderId() !== providerId) return;
      pickerState = 'error';
      error = localizedError(cause, 'Could not load model catalog.', translate);
    } finally {
      if (controller === requestController) controller = undefined;
    }
  }

  function handleSearch(value: string): void {
    searchQuery = value.trim();
    cancelPending();
    models = [];
    hasMore = false;
    error = '';
    const providerId = options.getProviderId();
    if (!providerId || !options.isEnabled() || !focused) {
      pickerState = 'idle';
      return;
    }
    if (searchQuery.length > 0 && searchQuery.length < MIN_MODEL_SEARCH_LENGTH) {
      pickerState = 'idle';
      return;
    }
    pickerState = 'loading';
    searchTimer = setTimeout(() => {
      searchTimer = undefined;
      void loadModels(providerId, searchQuery);
    }, MODEL_SEARCH_DEBOUNCE_MS);
  }

  function handleValueChange(model: string): void {
    searchQuery = '';
    options.onSelect(model);
  }

  function activate(): void {
    if (focused) return;
    focused = true;
    options.onActivate?.();
  }

  function deactivate(): void {
    if (!focused) return;
    focused = false;
    options.onDeactivate?.();
  }

  function handleFocusIn(): void {
    activate();
  }

  function handleFocusOut(event: FocusEvent): void {
    if (!focused) return;
    const next = event.relatedTarget as Node | null;
    const container = event.currentTarget as HTMLElement;
    if (next && container.contains(next)) return;
    deactivate();
  }

  function retry(): void {
    const providerId = options.getProviderId();
    if (!providerId || searchQuery.length === 1) return;
    const query = searchQuery;
    focused = true;
    activeProviderId = providerId;
    options.onActivate?.();
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = undefined;
      void loadModels(providerId, query);
    }, 0);
  }

  function dispose(): void {
    cancelPending();
    if (focused) options.onDeactivate?.();
  }

  return {
    dispose,
    handleSearch,
    handleValueChange,
    handleFocusIn,
    handleFocusOut,
    retry,
    get models() { return models; },
    get hasMore() { return hasMore; },
    get searchQuery() { return searchQuery; },
    get pickerState() { return pickerState; },
    get error() { return error; },
    get focused() { return focused; },
    get pickerItems() { return pickerItems; },
    get noOptionsText() { return noOptionsText; },
  };
}

export type ComboModelPickerStore = ReturnType<typeof createComboModelPickerStore>;
