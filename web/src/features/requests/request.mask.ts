import { storageGet, storageRemove, storageSetBestEffort } from '../../lib/storage';
export type MaskableRequestColumn = 'key' | 'model' | 'alias' | 'provider' | 'cost' | 'tokens' | 'status';

export interface MaskedColumnsState {
  key: boolean;
  model: boolean;
  alias: boolean;
  provider: boolean;
  cost: boolean;
  tokens: boolean;
  status: boolean;
  sensitive: boolean;
}

export interface MaskableColumnOption {
  id: MaskableRequestColumn;
  labelKey: string;
}

export const MASKABLE_COLUMNS: readonly MaskableColumnOption[] = [
  { id: 'key', labelKey: 'API key' },
  { id: 'model', labelKey: 'Model' },
  { id: 'alias', labelKey: 'Alias / Combo' },
  { id: 'provider', labelKey: 'Provider' },
  { id: 'cost', labelKey: 'Cost' },
  { id: 'tokens', labelKey: 'Tokens' },
  { id: 'status', labelKey: 'Status' },
];

export const DEFAULT_MASKED_COLUMNS: MaskedColumnsState = {
  alias: false,
  cost: false,
  key: false,
  model: false,
  provider: false,
  sensitive: false,
  status: false,
  tokens: false,
};

const STORAGE_KEY = 'exoroute:requests:masked_columns';

export function loadMaskedColumns(): MaskedColumnsState {
  if (typeof window === 'undefined') return { ...DEFAULT_MASKED_COLUMNS };
  try {
    const raw = storageGet(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MASKED_COLUMNS };
    const parsed = JSON.parse(raw);
    const sensitive = Boolean(parsed.sensitive);
    return {
      alias: Boolean(parsed.alias),
      cost: Boolean(parsed.cost) || sensitive,
      key: Boolean(parsed.key) || sensitive,
      model: Boolean(parsed.model) || sensitive,
      provider: Boolean(parsed.provider) || sensitive,
      sensitive,
      status: Boolean(parsed.status) || sensitive,
      tokens: Boolean(parsed.tokens) || sensitive,
    };
  } catch {
    return { ...DEFAULT_MASKED_COLUMNS };
  }
}

export function saveMaskedColumns(state: MaskedColumnsState): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized: MaskedColumnsState = {
      alias: Boolean(state.alias),
      cost: Boolean(state.cost),
      key: Boolean(state.key),
      model: Boolean(state.model),
      provider: Boolean(state.provider),
      sensitive: Boolean(state.sensitive),
      status: Boolean(state.status),
      tokens: Boolean(state.tokens),
    };
    storageSetBestEffort(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Best-effort persistence: storageSetBestEffort records the failure.
  }
}

/**
 * Masks a text value with asterisks up to a maximum of 3 characters ('***').
 * For example:
 * - "a" -> "*"
 * - "ab" -> "**"
 * - "abc" -> "***"
 * - "my-custom-combo" -> "***"
 * - null/undefined/empty -> "—"
 */
export function maskTextValue(value: string | null | undefined): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (!trimmed || trimmed === '—') return '—';
  const count = Math.min(Math.max(trimmed.length, 1), 3);
  return '*'.repeat(count);
}

export function countMaskedColumns(state: MaskedColumnsState): number {
  if (state.sensitive) return MASKABLE_COLUMNS.length;
  let count = 0;
  if (state.alias) count += 1;
  if (state.model) count += 1;
  if (state.provider) count += 1;
  if (state.key) count += 1;
  if (state.cost) count += 1;
  if (state.tokens) count += 1;
  if (state.status) count += 1;
  return count;
}
