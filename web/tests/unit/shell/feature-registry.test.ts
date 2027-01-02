import { strict as assert } from 'node:assert/strict';
import test from 'node:test';
import { canonicalRoute, featureComponentLoader, pageTitle, pageUsesShell } from '../../../src/app/feature-registry';

test('canonicalRoute collapses parameterized api-key-detail variants', () => {
  assert.equal(canonicalRoute('api-key-detail'), 'api-key-detail');
  assert.equal(canonicalRoute('api-key-detail:key-123'), 'api-key-detail');
  assert.equal(canonicalRoute('overview'), 'overview');
});

test('pageTitle and pageUsesShell resolve through the canonical route', () => {
  assert.equal(pageTitle('api-key-detail:key-123'), 'Key details');
  assert.equal(pageTitle('overview'), 'Overview');
  assert.equal(pageUsesShell('api-key-detail:key-123'), true);
  assert.equal(pageUsesShell('help'), true);
});

test('featureComponentLoader resolves known and parameterized routes', () => {
  assert.equal(typeof featureComponentLoader('overview'), 'function');
  assert.equal(typeof featureComponentLoader('api-key-detail:key-123'), 'function');
});

test('featureComponentLoader throws for unknown routes instead of substituting another page', () => {
  assert.throws(() => featureComponentLoader('no-such-page' as never), /Unknown dashboard route/);
});
