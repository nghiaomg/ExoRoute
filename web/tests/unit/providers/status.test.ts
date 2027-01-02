import assert from 'node:assert/strict';
import test from 'node:test';
import { providerStatus } from '../../../src/lib/catalog/provider-status.ts';

const base = { enabled: true, auth_type: 'bearer', api_key_count: 1, invalid_api_key_count: 0 };

test('disabled providers are paused regardless of traffic', () => {
  assert.equal(providerStatus({ ...base, enabled: false, requests: 10, failures: 10 }).key, 'paused');
});

test('a keyed provider without usable keys is unavailable', () => {
  assert.deepEqual(providerStatus({ ...base, api_key_count: 0 }), { key: 'unavailable', tone: 'fail' });
  assert.deepEqual(providerStatus({ ...base, api_key_count: 2, invalid_api_key_count: 2 }), { key: 'unavailable', tone: 'fail' });
});

test('keyless auth types are never unavailable for lack of keys', () => {
  assert.equal(providerStatus({ ...base, auth_type: 'none', api_key_count: 0 }).key, 'no-traffic');
});

test('error rate thresholds map to warn and fail tones', () => {
  assert.deepEqual(providerStatus({ ...base, requests: 100, failures: 5 }), { key: 'erroring', tone: 'warn' });
  assert.deepEqual(providerStatus({ ...base, requests: 100, failures: 50 }), { key: 'erroring', tone: 'fail' });
  assert.deepEqual(providerStatus({ ...base, requests: 100, failures: 1 }), { key: 'active', tone: 'ok' });
});

test('providers without traffic report no traffic yet rather than active', () => {
  assert.deepEqual(providerStatus({ ...base, requests: 0, failures: 0 }), { key: 'no-traffic', tone: 'muted' });
});
