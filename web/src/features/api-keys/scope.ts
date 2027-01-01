import type { Translate } from '../../lib/format';
import type { Provider } from '../../lib/types';

export const MAX_MODEL_RULES = 64;
export const MAX_MODEL_RULE_BYTES = 128;

export const MAX_VISIBLE_SCOPE_PROVIDERS = 30;

export function parseModelRules(text: string): string[] {
  return text
    .split('\n')
    .map((rule) => rule.trim())
    .filter((rule) => rule.length > 0);
}

export function modelRulesText(rules: string[] | null | undefined): string {
  return (rules ?? []).join('\n');
}

export function validateModelRules(text: string, tr: Translate): string {
  const rules = parseModelRules(text);
  if (rules.length > MAX_MODEL_RULES) {
    return tr('Too many model rules. An API key can allow at most {count} model rules.', { count: MAX_MODEL_RULES });
  }
  for (const rule of rules) {
    if (new TextEncoder().encode(rule).length > MAX_MODEL_RULE_BYTES) {
      return tr('A model rule is too long. Each entry must be at most {count} bytes.', { count: MAX_MODEL_RULE_BYTES });
    }
    // Reject whitespace and control characters to keep model rules predictable.
    // eslint-disable-next-line no-control-regex
    if (/[\s\u0000-\u001f\u007f]/.test(rule)) {
      return tr('A model rule must not contain whitespace or control characters.');
    }
    if (rule === '*') {
      return tr('A model prefix must not be only a wildcard.');
    }
    if (rule.includes('*') && !rule.endsWith('*')) {
      return tr("'*' is only supported as the last character of a model rule.");
    }
    if (rule.endsWith('*') && rule.slice(0, -1).includes('*')) {
      return tr("'*' is only supported as the last character of a model rule.");
    }
  }
  return '';
}

export interface AddableScopeProviders {
  options: Array<Pick<Provider, 'id' | 'name'>>;
  truncated: boolean;
}

export function addableScopeProviders(
  providers: Array<Pick<Provider, 'id' | 'name'>>,
  selectedProviderIds: string[],
  query: string,
): AddableScopeProviders {
  const normalized = query.trim().toLocaleLowerCase();
  const selected = new Set(selectedProviderIds);
  const matching = providers.filter(
    (provider) =>
      !selected.has(provider.id) &&
      (!normalized ||
        provider.name.toLocaleLowerCase().includes(normalized) ||
        provider.id.toLocaleLowerCase().includes(normalized)),
  );
  return {
    options: matching.slice(0, MAX_VISIBLE_SCOPE_PROVIDERS),
    truncated: matching.length > MAX_VISIBLE_SCOPE_PROVIDERS,
  };
}

export function toggleProviderScope(
  selected: string[],
  providerId: string,
  allowed: boolean,
): string[] {
  const next = allowed
    ? [...selected, providerId]
    : selected.filter((id) => id !== providerId);
  return next.filter((id, index) => next.indexOf(id) === index);
}
