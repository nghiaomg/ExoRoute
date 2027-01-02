import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesThresholds, requestThresholds, viewFromQuery, viewToQuery, withSavedView, type RequestView } from '../../../src/features/requests/request.views';

const view: RequestView = {
  search: 'gpt', status: '4xx', provider: 'p1', model: '', key: '', endpoint: 'all', range: '7d', minDuration: '1500', minCost: '0.25', failover: true,
};

test('a view round-trips through its shareable query', () => {
  assert.deepEqual(viewFromQuery(viewToQuery(view)), view);
  assert.equal(viewFromQuery(''), null);
  assert.equal(viewFromQuery('?status=bogus&range=1y'), null);
});

test('thresholds convert dollars and exclude rows that lack the value', () => {
  const thresholds = requestThresholds(view);
  assert.deepEqual(thresholds, { min_duration_ms: 1500, min_cost_micro_usd: 250_000, failover: true });
  const row = { duration_ms: 2000, cost_micro_usd: 300_000, attempts: 2 };
  assert.equal(matchesThresholds(row as never, thresholds), true);
  assert.equal(matchesThresholds({ ...row, attempts: 1 } as never, thresholds), false);
  assert.equal(matchesThresholds({} as never, thresholds), false);
  assert.deepEqual(requestThresholds({ minDuration: '-1', minCost: 'x', failover: false }), { min_duration_ms: undefined, min_cost_micro_usd: undefined, failover: undefined });
});

test('saving under an existing name replaces it', () => {
  const saved = withSavedView([{ name: 'a', query: 'q=1' }, { name: 'b', query: '' }], 'b', 'q=2');
  assert.deepEqual(saved, [{ name: 'b', query: 'q=2' }, { name: 'a', query: 'q=1' }]);
});
