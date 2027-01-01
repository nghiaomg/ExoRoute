
import type { GatewayApiKey, Provider } from '../../lib/types';

export type RequestFilterOption = {
  label: string;
  value: string;
  hint?: string;
  keywords?: string;
};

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
