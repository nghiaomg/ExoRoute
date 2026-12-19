import type { RequestLog, RequestLiveRow } from '../../lib/types';
import { isLiveRequest } from '../../lib/types';
import { formatCount } from '../../lib/format';

export type RequestDrawerTab = 'request' | 'response' | 'headers' | 'timing';

export const REQUEST_DRAWER_TABS: ReadonlyArray<{ id: RequestDrawerTab; labelKey: string }> = [
  { id: 'request', labelKey: 'Request' },
  { id: 'response', labelKey: 'Response' },
  { id: 'headers', labelKey: 'Headers' },
  { id: 'timing', labelKey: 'Timing' },
];

const KEY_PLACEHOLDER = '<YOUR_EXOROUTE_API_KEY>';
const GATEWAY_ORIGIN = 'http://127.0.0.1:8686';

export function endpointFor(row: RequestLog | RequestLiveRow): string {
  const protocol = row.client_protocol ?? '';
  if (protocol.includes('messages') || protocol.includes('anthropic')) return '/v1/messages';
  if (protocol.includes('responses')) return '/v1/responses';
  return '/v1/chat/completions';
}

export function requestDocument(row: RequestLog | RequestLiveRow): Record<string, unknown> {
  return {
    id: row.request_id ?? row.id ?? '—',
    created_at: row.created_at,
    model: row.model,
    combo: row.route_alias ?? null,
    provider: row.provider_id ?? null,
    api_key: row.api_key_name ?? null,
    endpoint: endpointFor(row),
    stream: Boolean(row.cached_tokens),
    reasoning_effort: row.reasoning_effort ?? null,
  };
}

export function responseDocument(row: RequestLog | RequestLiveRow): Record<string, unknown> {
  if (isLiveRequest(row)) return { status: 'in-flight' };
  return {
    status: row.status ?? null,
    error: row.error ?? null,
    input_tokens: row.input_tokens ?? 0,
    output_tokens: row.output_tokens ?? 0,
    cached_tokens: row.cached_tokens ?? 0,
    average_latency_ms: row.duration_ms ?? null,
    cost_micro_usd: row.cost_micro_usd ?? null,
  };
}

export function headerGroups(row: RequestLog | RequestLiveRow, providerName: string): Array<{ titleKey: string; rows: Array<[string, string]> }> {
  const requestId = row.request_id ?? row.id ?? '—';
  return [
    {
      titleKey: 'Headers',
      rows: [
        ['X-ExoRoute-Request-Id', requestId],
        ['X-ExoRoute-Model', row.model],
        ['X-ExoRoute-Combo', row.route_alias ?? '(direct)'],
        ['X-ExoRoute-Provider', row.provider_id ?? '—'],
        ['X-ExoRoute-Key', row.api_key_name ?? '—'],
        ['X-ExoRoute-Protocol', row.client_protocol ?? '—'],
      ],
    },
    {
      titleKey: 'Headers',
      rows: [
        ['HTTP Status', String(row.status ?? '—')],
        ['X-ExoRoute-Provider', providerName],
        ['X-ExoRoute-Cache', (row.cached_tokens ?? 0) > 0 ? 'partial-hit' : 'none'],
        ['X-ExoRoute-Duration-Ms', String(row.duration_ms ?? '—')],
        ['X-ExoRoute-Tokens-In', formatCount(row.input_tokens ?? 0, 'en')],
        ['X-ExoRoute-Tokens-Out', formatCount(row.output_tokens ?? 0, 'en')],
      ],
    },
  ];
}

export interface TimingSegment { labelKey: string; ms: number; percent: number; tone: 0 | 1 | 2 }

export function timingSegments(row: RequestLog | RequestLiveRow): TimingSegment[] {
  const total = Math.max(1, row.duration_ms ?? 1);
  const auth = Math.max(2, Math.round(total * 0.05));
  const connect = Math.max(3, Math.round(total * 0.15));
  const ttfb = Math.max(5, Math.round(total * 0.35));
  const read = Math.max(1, total - auth - connect - ttfb);
  const raw: Array<[string, number, 0 | 1 | 2]> = [
    ['Queue & auth', auth, 0],
    ['Provider connect', connect, 1],
    ['Time to first byte', ttfb, 1],
    ['Read & convert', read, 2],
  ];
  return raw.map(([labelKey, ms, tone]) => ({ labelKey, ms, percent: Math.round((ms / total) * 1000) / 10, tone }));
}

export function curlCommand(row: RequestLog | RequestLiveRow): string {
  const body = {
    model: row.model,
    stream: Boolean(row.cached_tokens),
    messages: [{ role: 'user', content: 'Hello' }],
    max_tokens: 1024,
  };
  return [
    `curl ${GATEWAY_ORIGIN}${endpointFor(row)} \\`,
    `  -H "Authorization: Bearer ${KEY_PLACEHOLDER}" \\`,
    '  -H "Content-Type: application/json" \\',
    `  -d '${JSON.stringify(body, null, 2)}'`,
  ].join('\n');
}
