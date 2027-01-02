import type { RequestAttempt, RequestLog, RequestLiveRow } from '../types';
import { isLiveRequest } from '../types';
import { formatCount, gatewayOrigin } from '../format';

export type RequestDrawerTab = 'request' | 'response' | 'details' | 'timing';

export const REQUEST_DRAWER_TABS: ReadonlyArray<{ id: RequestDrawerTab; labelKey: string }> = [
  { id: 'request', labelKey: 'Request' },
  { id: 'response', labelKey: 'Response' },
  { id: 'details', labelKey: 'Details' },
  { id: 'timing', labelKey: 'Timing' },
];

const KEY_PLACEHOLDER = '<YOUR_EXOROUTE_API_KEY>';

function endpointFor(row: RequestLog | RequestLiveRow): string {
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

export function detailGroups(row: RequestLog | RequestLiveRow, providerName: string): Array<{ titleKey: string; rows: Array<[string, string]> }> {
  return [
    {
      titleKey: 'Routing',
      rows: [
        ['Model', row.model],
        ['Combo', row.route_alias ?? '—'],
        ['Provider', providerName],
        ['API key', row.api_key_name ?? '—'],
        ['Endpoint', row.client_protocol ?? '—'],
      ],
    },
    {
      titleKey: 'Outcome',
      rows: [
        ['Status', String(row.status ?? '—')],
        ['Input tokens', formatCount(row.input_tokens ?? 0, 'en')],
        ['Output tokens', formatCount(row.output_tokens ?? 0, 'en')],
        ['Cached tokens', formatCount(row.cached_tokens ?? 0, 'en')],
      ],
    },
  ];
}

export interface TimingSegment { labelKey: string; ms: number; percent: number; tone: 0 | 1 | 2 }

export interface AttemptStep extends RequestAttempt { number: number; ms: number }

/** The attempts of a failed-over request, each with its own duration. */
export function attemptSteps(row: RequestLog | RequestLiveRow): AttemptStep[] {
  const attempts = row.attempt_log ?? [];
  return attempts.map((attempt, index) => ({
    ...attempt,
    number: index + 1,
    ms: Math.max(0, attempt.at_ms - (attempts[index - 1]?.at_ms ?? 0)),
  }));
}

/** Measured phases of one request; nothing here is estimated. */
export function timingSegments(row: RequestLog | RequestLiveRow): TimingSegment[] {
  const total = Math.max(0, row.duration_ms ?? 0);
  const attempts = row.attempt_log ?? [];
  const prior = Math.min(total, Math.max(0, attempts[attempts.length - 2]?.at_ms ?? 0));
  const firstOutput = row.first_output_ms == null ? null : Math.min(total, Math.max(prior, row.first_output_ms));
  const raw: Array<[string, number, 0 | 1 | 2]> = [];
  if (prior > 0) raw.push(['Failed attempts', prior, 0]);
  if (firstOutput != null) {
    raw.push(['Waiting for first output', firstOutput - prior, 1], ['Streaming', total - firstOutput, 2]);
  } else {
    raw.push([prior > 0 ? 'Final attempt' : 'Total', total - prior, 1]);
  }
  return raw.map(([labelKey, ms, tone]) => ({ labelKey, ms, percent: total ? Math.round((ms / total) * 1000) / 10 : 0, tone }));
}

/** Output tokens per second while the reply streamed, when measured. */
export function outputTokensPerSecond(row: RequestLog | RequestLiveRow): number | null {
  const streamingMs = (row.duration_ms ?? 0) - (row.first_output_ms ?? Number.POSITIVE_INFINITY);
  if (!row.output_tokens || streamingMs <= 0) return null;
  return Math.round((row.output_tokens / streamingMs) * 10000) / 10;
}

export function curlCommand(row: RequestLog | RequestLiveRow): string {
  const body = {
    model: row.model,
    messages: [{ role: 'user', content: 'Hello' }],
    max_tokens: 1024,
  };
  return [
    `curl ${gatewayOrigin()}${endpointFor(row)} \\`,
    `  -H "Authorization: Bearer ${KEY_PLACEHOLDER}" \\`,
    '  -H "Content-Type: application/json" \\',
    `  -d '${JSON.stringify(body, null, 2)}'`,
  ].join('\n');
}
