import assert from 'node:assert/strict';
import test from 'node:test';
import { historyLine, historySeries } from '../../../src/features/quota/quota.history.ts';

const quota = (id: string, remaining_percent: number) => ({ id, label: id.toUpperCase(), remaining_percent });

test('readings group into one series per quota on a fixed percent scale', () => {
  const series = historySeries([
    { minute: 100, quotas: [quota('weekly', 100)] },
    { minute: 130, quotas: [quota('weekly', 50), quota('daily', 0)] },
  ]);
  assert.deepEqual(series.map((entry) => [entry.id, entry.readings.length]), [['weekly', 2], ['daily', 1]]);
  assert.equal(historyLine(series[0].readings), '0.00,0.00 100.00,20.00');
});
