import { ERROR_RATE_FAIL, ERROR_RATE_WARN, errorRate } from './failure-rate';
import type { Translate } from './format';

export type ProviderStatusKey = 'paused' | 'unavailable' | 'erroring' | 'no-traffic' | 'active';
export type ProviderStatusTone = 'off' | 'fail' | 'warn' | 'muted' | 'ok';

export interface ProviderStatusInput {
  enabled: boolean;
  auth_type?: string | null;
  api_key_count?: number;
  invalid_api_key_count?: number;
  requests?: number;
  failures?: number;
}

export interface ProviderStatus {
  key: ProviderStatusKey;
  tone: ProviderStatusTone;
}

const KEYLESS_AUTH = new Set(['none', 'oauth']);

export function providerStatus(input: ProviderStatusInput): ProviderStatus {
  if (!input.enabled) return { key: 'paused', tone: 'off' };
  const keys = input.api_key_count;
  const needsKey = !KEYLESS_AUTH.has(input.auth_type ?? 'none');
  if (needsKey && keys === 0) return { key: 'unavailable', tone: 'fail' };
  if (typeof keys === 'number' && keys > 0 && (input.invalid_api_key_count ?? 0) >= keys) return { key: 'unavailable', tone: 'fail' };
  const requests = input.requests ?? 0;
  if (requests === 0) return { key: 'no-traffic', tone: 'muted' };
  const rate = errorRate(input.failures ?? 0, requests);
  if (rate >= ERROR_RATE_FAIL) return { key: 'erroring', tone: 'fail' };
  if (rate >= ERROR_RATE_WARN) return { key: 'erroring', tone: 'warn' };
  return { key: 'active', tone: 'ok' };
}

export function providerStatusLabel(status: ProviderStatus, tr: Translate): string {
  const labels: Record<ProviderStatusKey, string> = {
    paused: tr('Paused'),
    unavailable: tr('Unavailable'),
    erroring: tr('Erroring'),
    'no-traffic': tr('No traffic yet'),
    active: tr('Active'),
  };
  return labels[status.key];
}
