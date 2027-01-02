import { strict as assert } from 'node:assert/strict';
import test from 'node:test';
import { canonicalRoute, featureComponentLoader, pageTitle, pageUsesShell } from '../../../src/app/feature-registry';
import { dashboardPathFor } from '../../../src/lib/navigation/app-router';
import { pageAfterLogin, pageFromPath } from '../../../src/lib/navigation/navigation';

test('provider detail has a path route like /providers/:id', () => {
  assert.equal(pageFromPath('/providers/openai'), 'provider-detail:openai');
  assert.equal(pageFromPath('/providers/openai/'), 'provider-detail:openai');
  assert.equal(dashboardPathFor('provider-detail:openai'), '/providers/openai');
  assert.equal(canonicalRoute('provider-detail:openai'), 'provider-detail');
  assert.equal(pageTitle('provider-detail:openai'), 'Provider details');
  assert.equal(pageUsesShell('provider-detail:openai'), true);
  assert.equal(typeof featureComponentLoader('provider-detail:openai'), 'function');
});

test('login return path preserves a provider detail route', () => {
  assert.equal(pageAfterLogin('?next=/providers/openai'), 'provider-detail:openai');
});
