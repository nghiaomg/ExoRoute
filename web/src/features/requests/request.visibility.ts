import { storageGetJson, storageSetBestEffort } from '../../lib/browser/storage';

export const REQUEST_COLUMNS = {
  time: { label: 'Time', width: 124, numeric: false },
  status: { label: 'Status', width: 76, numeric: false },
  provider: { label: 'Provider', width: 132, numeric: false },
  key: { label: 'Key', width: 132, numeric: false },
  latency: { label: 'Latency', width: 92, numeric: true },
  tokens: { label: 'Tokens', width: 146, numeric: true },
  cost: { label: 'Cost', width: 108, numeric: true },
} as const;

export type RequestColumn = keyof typeof REQUEST_COLUMNS;
export type HideableRequestField = RequestColumn | 'combo';
export type RequestColumnLayout = { order: RequestColumn[]; hidden: Partial<Record<HideableRequestField, boolean>> };
const defaultOrder = Object.keys(REQUEST_COLUMNS) as RequestColumn[];
const storageKey = 'exoroute:requests:hidden_columns';

export function defaultColumnLayout(): RequestColumnLayout {
  return { order: [...defaultOrder], hidden: {} };
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

export function loadColumnLayout(): RequestColumnLayout {
  const saved = objectOf(storageGetJson(storageKey));
  if (!saved) return defaultColumnLayout();
  const flags = objectOf(saved.hidden) ?? saved;
  const hidden: RequestColumnLayout['hidden'] = {};
  for (const field of [...defaultOrder, 'combo'] as const) {
    if (flags[field] === true) hidden[field] = true;
  }
  const order = new Set<RequestColumn>();
  if (Array.isArray(saved.order)) {
    for (const item of saved.order) {
      if (defaultOrder.includes(item)) order.add(item);
    }
  }
  for (const column of defaultOrder) order.add(column);
  return { order: [...order], hidden };
}

export function saveColumnLayout(layout: RequestColumnLayout): void {
  storageSetBestEffort(storageKey, JSON.stringify(layout));
}

export function moveRequestColumn(order: RequestColumn[], column: RequestColumn, delta: -1 | 1): RequestColumn[] {
  const index = order.indexOf(column);
  const adjacent = index + delta;
  if (index < 0 || adjacent < 0 || adjacent >= order.length) return order;
  const next = [...order];
  [next[index], next[adjacent]] = [next[adjacent], next[index]];
  return next;
}
