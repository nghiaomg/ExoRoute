import type { RequestLog } from '../../lib/types';
import { maskTextValue, type MaskedColumnsState } from './request.mask';

export interface CsvExportOptions {
  maskedColumns?: MaskedColumnsState;
}

export const MAX_EXPORT_ROWS = 1000;

const HEADER = [
  'created_at',
  'request_id',
  'api_key_id',
  'api_key_name',
  'model',
  'route_alias',
  'provider_id',
  'client_protocol',
  'upstream_protocol',
  'status',
  'duration_ms',
  'input_tokens',
  'output_tokens',
  'cached_tokens',
  'cache_input_tokens',
  'cost_micro_usd',
  'error',
] as const;

export function escapeCsvField(value: string): string {
  const guarded = /^[=+\-@]/.test(value) ? `'${value}` : value;
  if (!/[";\n\r,]/.test(guarded)) return guarded;
  return `"${guarded.replaceAll('"', '""')}"`;
}

function cell(row: RequestLog, field: (typeof HEADER)[number]): string {
  const value = row[field];
  if (value === null || value === undefined) return '';
  return String(value);
}

export function requestsToCsv(rows: readonly RequestLog[], options: CsvExportOptions = {}): string {
  const masked = options.maskedColumns;
  const lines: string[] = [HEADER.join(',')];
  for (const row of rows) {
    const cells: string[] = HEADER.map((field) => {
      let value = cell(row, field);

      if (masked?.key && field === 'api_key_name') value = value ? maskTextValue(value) : '';
      if (masked?.model && field === 'model') value = value ? maskTextValue(value) : '';
      if (masked?.alias && field === 'route_alias') value = value ? maskTextValue(value) : '';
      if (masked?.provider && field === 'provider_id') value = value ? maskTextValue(value) : '';
      if (masked?.cost && field === 'cost_micro_usd') value = value ? '***' : '';
      if (masked?.tokens && ['input_tokens', 'output_tokens', 'cached_tokens', 'cache_input_tokens'].includes(field)) value = value ? '***' : '';
      if (masked?.status && field === 'status') value = value ? '***' : '';
      return escapeCsvField(value);
    });
    lines.push(cells.join(','));
  }
  return lines.join('\n');
}

export function requestsCsvFilename(now: Date = new Date()): string {
  return `exoroute-requests-${now.toISOString().replace(/[:.]/g, '-').slice(0, 19)}.csv`;
}
