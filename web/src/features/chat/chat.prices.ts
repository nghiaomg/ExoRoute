import { storageGet, storageRemove, storageSet } from '../../lib/storage';

export interface ModelPrice {
  
  currency: string;
  
  inputPerMillion: number;
  
  outputPerMillion: number;
}

export type PriceTable = Record<string, ModelPrice>;

const PRICE_STORAGE_KEY = 'exoroute.workspace-chat.prices.v1';
const MAX_PRICE_ROWS = 500;
const MAX_PRICE_MODEL_KEY_CHARS = 256;

export function loadPriceTable(): PriceTable {
  try {
    const raw = storageGet(PRICE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const entries = Object.entries(parsed as Record<string, unknown>).slice(0, MAX_PRICE_ROWS);
    const table: PriceTable = {};
    for (const [key, value] of entries) {
      if (!key || key.length > MAX_PRICE_MODEL_KEY_CHARS) continue;
      if (!value || typeof value !== 'object') continue;
      const row = value as Partial<ModelPrice>;
      const input = Number(row.inputPerMillion);
      const output = Number(row.outputPerMillion);
      table[key] = {
        currency: typeof row.currency === 'string' ? row.currency.slice(0, 8) : '',
        inputPerMillion: Number.isFinite(input) && input >= 0 ? input : 0,
        outputPerMillion: Number.isFinite(output) && output >= 0 ? output : 0,
      };
    }
    return table;
  } catch {
    return {};
  }
}

export function savePriceTable(table: PriceTable): void {
  try {
    storageSet(PRICE_STORAGE_KEY, JSON.stringify(table));
  } catch {

  }
}

export function estimateSessionCost(
  table: PriceTable,
  modelId: string,
  inputTokens: number,
  outputTokens: number,
): { currency: string; amount: number } | null {
  const row = table[modelId];
  if (!row) return null;
  const amount =
    (inputTokens / 1_000_000) * row.inputPerMillion +
    (outputTokens / 1_000_000) * row.outputPerMillion;
  return { currency: row.currency, amount };
}
