

import { apiKeyApi, providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { GatewayApiKey, Provider } from '../../lib/types';

export type RequestFilterOption = {
  label: string;
  value: string;
  hint?: string;
  keywords?: string;
};

const API_KEY_SEARCH_DEBOUNCE_MS = 250;

const REMEMBERED_OPTION_LIMIT = 200;

export function apiKeyFilterOption(key: GatewayApiKey): RequestFilterOption {
  return { label: key.name, value: key.id, hint: key.id, keywords: key.id };
}

export function providerFilterOption(provider: Provider): RequestFilterOption {
  return { label: provider.name, value: provider.id, hint: provider.id, keywords: provider.id };
}

export function rememberOption(
  remembered: ReadonlyMap<string, RequestFilterOption>,
  option: RequestFilterOption,
  limit = REMEMBERED_OPTION_LIMIT,
): Map<string, RequestFilterOption> {
  const next = new Map(remembered);
  next.delete(option.value);
  next.set(option.value, option);
  while (next.size > limit) {
    const oldest = next.keys().next().value;
    if (oldest === undefined) break;
    next.delete(oldest);
  }
  return next;
}

export function withPinnedOption(
  options: RequestFilterOption[],
  value: string,
  label: string,
): RequestFilterOption[] {
  if (!value || options.some((option) => option.value === value)) return options;
  return [{ label: label || value, value, hint: value }, ...options];
}

export type RequestFilterOptions = {
  apiKeyOptions: RequestFilterOption[];
  providerOptions: RequestFilterOption[];
  apiKeysLoading: boolean;
  apiKeysError: string;
  providersError: string;

  apiKeyLabel: (value: string) => string;
  providerLabel: (value: string) => string;
};

export type RequestFilterOptionsController = {

  searchApiKeys: (query: string) => void;
  loadProviders: () => void;
  destroy: () => void;
};

type RequestFilterOptionsConfig = {
  tr: Translate;
  onChange: (options: RequestFilterOptions) => void;
};

export function createRequestFilterOptions(
  config: RequestFilterOptionsConfig,
): RequestFilterOptionsController {
  const { tr } = config;
  let rememberedApiKeys = new Map<string, RequestFilterOption>();
  let rememberedProviders = new Map<string, RequestFilterOption>();
  let apiKeyOptions: RequestFilterOption[] = [];
  let providerOptions: RequestFilterOption[] = [];
  let apiKeysLoading = false;
  let apiKeysError = '';
  let providersError = '';
  let apiKeyGeneration = 0;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let activeController: AbortController | null = null;
  let destroyed = false;

  function emit(): void {
    config.onChange({
      apiKeyOptions,
      providerOptions,
      apiKeysLoading,
      apiKeysError,
      providersError,
      apiKeyLabel: (value: string) => rememberedApiKeys.get(value)?.label ?? value,
      providerLabel: (value: string) => rememberedProviders.get(value)?.label ?? value,
    });
  }

  function cancelSearch(): void {
    if (searchTimer !== null) clearTimeout(searchTimer);
    searchTimer = null;
    activeController?.abort();
    activeController = null;
  }

  async function fetchApiKeys(query: string): Promise<void> {
    const generation = ++apiKeyGeneration;
    cancelSearch();
    const controller = new AbortController();
    activeController = controller;
    apiKeysLoading = true;
    apiKeysError = '';
    emit();
    try {
      const page = await apiKeyApi.apiKeys({ q: query }, controller.signal);
      if (destroyed || generation !== apiKeyGeneration || controller.signal.aborted) return;
      const options = page.api_keys.map(apiKeyFilterOption);
      for (const option of options) {
        rememberedApiKeys = rememberOption(rememberedApiKeys, option);
      }
      apiKeyOptions = options;
    } catch (error) {
      if (destroyed || generation !== apiKeyGeneration || controller.signal.aborted) return;
      apiKeysError = localizedError(error, 'Could not search API keys.', tr);
      apiKeyOptions = [];
    } finally {
      if (!destroyed && generation === apiKeyGeneration) {
        apiKeysLoading = false;
        emit();
      }
    }
  }

  async function fetchProviders(): Promise<void> {
    providersError = '';
    emit();
    try {
      const providers = await providerApi.providers();
      if (destroyed) return;
      const options = providers.map(providerFilterOption);
      for (const option of options) {
        rememberedProviders = rememberOption(rememberedProviders, option);
      }
      providerOptions = options;
    } catch (error) {
      if (destroyed) return;
      providersError = localizedError(error, 'Could not load providers.', tr);
      providerOptions = [];
    }
    if (!destroyed) emit();
  }

  return {
    searchApiKeys: (query: string) => {
      if (searchTimer !== null) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchTimer = null;
        void fetchApiKeys(query);
      }, API_KEY_SEARCH_DEBOUNCE_MS);
    },
    loadProviders: () => {
      void fetchProviders();
    },
    destroy: () => {
      destroyed = true;
      apiKeyGeneration += 1;
      cancelSearch();
    },
  };
}
