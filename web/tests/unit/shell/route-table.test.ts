import { strict as assert } from 'node:assert/strict';
import test from 'node:test';
import { dashboardPages, pageFromPath, pagePaths } from '../../../src/lib/navigation/navigation';
import { featureComponentLoader, pageUsesShell } from '../../../src/app/feature-registry';

test('every dashboard page round-trips through its declared path', () => {
  for (const page of dashboardPages) {
    if (page === 'api-key-detail' || page === 'provider-detail') continue;
    assert.equal(pageFromPath(pagePaths[page]), page);
  }
});

test('every dashboard page has a feature loader and the app shell', () => {
  for (const page of dashboardPages) {
    assert.equal(pageUsesShell(page), true, `${page} must use the dashboard shell`);
    assert.equal(typeof featureComponentLoader(page), 'function', `${page} must have a feature loader`);
  }
});

test('detail routes resolve one id segment and reject deeper or empty paths', () => {
  assert.equal(pageFromPath('/api-keys/key-1'), 'api-key-detail:key-1');
  assert.equal(pageFromPath('/providers/openai/'), 'provider-detail:openai');
  assert.equal(pageFromPath('/api-keys/key-1/extra'), 'not-found');
  assert.equal(pageFromPath('/providers/a/b'), 'not-found');
  assert.equal(pageFromPath('/providers/'), 'providers');
  assert.equal(pageFromPath('/api-keys'), 'api-keys');
});

test('legacy aliases keep resolving to their current pages', () => {
  assert.equal(pageFromPath('/routes'), 'combos');
  assert.equal(pageFromPath('/docs/api-reference'), 'docs-reference');
  assert.equal(pageFromPath('/docs/api-reference/'), 'docs-reference');
});

test('unknown and root paths keep their fallback behavior', () => {
  assert.equal(pageFromPath('/'), 'overview');
  assert.equal(pageFromPath('/no-such-page'), 'not-found');
  assert.equal(pageFromPath('/404'), 'not-found');
});
