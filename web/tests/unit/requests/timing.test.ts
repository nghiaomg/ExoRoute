import assert from 'node:assert/strict';
import test from 'node:test';
import { attemptSteps, outputTokensPerSecond, timingSegments } from '../../../src/lib/requests/request-detail.ts';
import type { RequestLog } from '../../../src/lib/types/requests.ts';

const base: RequestLog = { model: 'm', duration_ms: 1000, output_tokens: 60, created_at: '' };
const attempt = (status: number, at_ms: number) => ({ model: 'm', upstream_protocol: 'messages', status, at_ms });
const shape = (row: RequestLog) => timingSegments(row).map((segment) => [segment.labelKey, segment.ms]);

test('an unmeasured request is one total, with no invented phases', () => {
  assert.deepEqual(shape(base), [['Total', 1000]]);
  assert.equal(outputTokensPerSecond(base), null);
});

test('a measured stream splits at the first output', () => {
  const row = { ...base, first_output_ms: 400 };
  assert.deepEqual(shape(row), [['Waiting for first output', 400], ['Streaming', 600]]);
  assert.equal(outputTokensPerSecond(row), 100);
});

test('a failover shows the time lost to earlier attempts', () => {
  const row = { ...base, attempt_log: [attempt(502, 250), attempt(200, 1000)] };
  assert.deepEqual(shape(row), [['Failed attempts', 250], ['Final attempt', 750]]);
  assert.deepEqual(attemptSteps(row).map((step) => [step.number, step.ms]), [[1, 250], [2, 750]]);
});
