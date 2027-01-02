import { strict as assert } from 'node:assert/strict';
import test from 'node:test';
import { overviewStatus, type ProviderHealth } from '../../../src/features/overview/overview.data';

const healthy: ProviderHealth = { total: 3, active: 3, degraded: 0, disabled: 0, invalidKeys: 0 };

test('reports no traffic before judging health', () => {
  assert.deepEqual(overviewStatus({ total: 0, failures: 0, health: healthy }), { tone: 'idle', message: 'No traffic in this range' });
});

test('reports healthy when traffic succeeds and providers are active', () => {
  assert.deepEqual(overviewStatus({ total: 200, failures: 2, health: healthy }), { tone: 'ok', message: 'Healthy' });
});

test('warns when the error rate reaches five percent', () => {
  assert.deepEqual(overviewStatus({ total: 100, failures: 5, health: healthy }), { tone: 'warn', message: 'Errors elevated' });
});

test('fails when at least half of the requests fail', () => {
  assert.deepEqual(overviewStatus({ total: 10, failures: 5, health: healthy }), { tone: 'fail', message: 'Most requests are failing' });
});

test('warns about degraded providers when errors are low', () => {
  const degraded = { ...healthy, active: 2, degraded: 1 };
  assert.deepEqual(overviewStatus({ total: 100, failures: 0, health: degraded }), { tone: 'warn', message: 'Some providers degraded' });
});

test('fails when providers exist but none is active', () => {
  const none = { total: 2, active: 0, degraded: 2, disabled: 0, invalidKeys: 0 };
  assert.deepEqual(overviewStatus({ total: 50, failures: 0, health: none }), { tone: 'fail', message: 'No healthy providers' });
});

test('reports elevated errors rather than no healthy providers when the only provider is failing some requests', () => {
  const erroring = { total: 1, active: 0, degraded: 1, disabled: 0, invalidKeys: 0, erroring: 1 };
  assert.deepEqual(overviewStatus({ total: 42, failures: 6, health: erroring }), { tone: 'warn', message: 'Errors elevated' });
});
