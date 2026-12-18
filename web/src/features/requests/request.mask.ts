/**
 * Value masking for the Requests page CSV export.
 *
 * A masked column renders as asterisks in the file. Visibility (whether a
 * column exists at all) is owned by `request.visibility.ts`; masking only
 * applies to values that remain visible, mirroring the table.
 */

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
  if (state.sensitive) return 7;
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
