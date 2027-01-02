import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { costPerThousandTokens, latencySummary, modelRequestShares, percentile, segmentPercent, statusClassCounts } from '../../../src/features/key-portal/key-portal.stats.ts';

describe('key portal stats', () => {
  test('groups status codes into exactly one class each', () => {
    const counts = statusClassCounts([{ status_code: 200 }, { status_code: 204 }, { status_code: 404 }, { status_code: 429 }, { status_code: 502 }]);
    assert.deepEqual(counts, { success: 2, clientError: 2, serverError: 1 });
  });

  test('nearest-rank percentile and empty input', () => {
    assert.equal(percentile([], 0.5), 0);
    assert.equal(percentile([5, 1, 3, 2, 4], 0.5), 3);
    assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95), 10);
    assert.equal(percentile([7], 0.95), 7);
  });

  test('latency summary reports count, median, p95 and max', () => {
    const summary = latencySummary([{ latency_ms: 10 }, { latency_ms: 20 }, { latency_ms: 30 }]);
    assert.deepEqual(summary, { count: 3, p50: 20, p95: 30, max: 30 });
    assert.deepEqual(latencySummary([]), { count: 0, p50: 0, p95: 0, max: 0 });
  });

  test('cost per thousand tokens is null without tokens or cost', () => {
    assert.equal(costPerThousandTokens(0, 1000), null);
    assert.equal(costPerThousandTokens(500, 0), null);
    assert.equal(costPerThousandTokens(2000, 1000), 2000);
  });

  test('model shares split requests into succeeded and failed', () => {
    const shares = modelRequestShares([{ model: 'm', provider: 'p', requests: 10, failed: 3, total_tokens: 0, cost_micro_usd: 0, avg_latency_ms: 0 }]);
    assert.equal(shares[0].succeeded, 7);
    assert.equal(shares[0].failed, 3);
  });

  test('segment percent is bounded and zero for empty totals', () => {
    assert.equal(segmentPercent(1, 4), 25);
    assert.equal(segmentPercent(5, 0), 0);
    assert.equal(segmentPercent(-1, 4), 0);
  });
});
