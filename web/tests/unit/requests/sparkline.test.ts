import assert from 'node:assert/strict';
import test from 'node:test';
import { sparklineGeometry, sparklineSeries } from '../../../src/features/requests/request.sparkline';
import type { SeriesPoint } from '../../../src/lib/types';

function point(overrides: Partial<SeriesPoint>): SeriesPoint {
  return {
    start: '2027-01-01T00:00:00Z',
    requests: 0,
    successes: 0,
    failures: 0,
    input_tokens: 0,
    output_tokens: 0,
    average_latency_ms: 0,
    ...overrides,
  } as SeriesPoint;
}

test('success rate per bucket skips buckets without requests', () => {
  const points = [
    point({ start: 'a', requests: 4, successes: 3 }),
    point({ start: 'b', requests: 0, successes: 0 }),
    point({ start: 'c', requests: 2, successes: 2 }),
  ];
  const series = sparklineSeries(points, (p) => (p.successes / p.requests) * 100, (p) => p.requests > 0);
  assert.deepEqual(series.values, [75, 100]);
  assert.deepEqual(series.starts, ['a', 'c']);
});

test('a rising series draws lower y for higher values', () => {
  const shape = sparklineGeometry([1, 2, 3]);
  assert.ok(shape);
  const ys = shape.line.split(' ').map((pair) => Number(pair.split(',')[1]));
  assert.ok(ys[0] > ys[1] && ys[1] > ys[2]);
  assert.equal(shape.min, 1);
  assert.equal(shape.max, 3);
});

test('a flat series is drawn at mid height instead of dividing by zero', () => {
  const shape = sparklineGeometry([5, 5, 5]);
  assert.ok(shape);
  assert.ok(shape.line.split(' ').every((pair) => pair.endsWith(',24.00')));
});

test('fewer than two points draw nothing', () => {
  assert.equal(sparklineGeometry([]), null);
  assert.equal(sparklineGeometry([7]), null);
});

test('non-finite values count as zero', () => {
  const series = sparklineSeries([point({ start: 'a', requests: 1, average_latency_ms: Number.NaN })], (p) => p.average_latency_ms);
  assert.deepEqual(series.values, [0]);
});
