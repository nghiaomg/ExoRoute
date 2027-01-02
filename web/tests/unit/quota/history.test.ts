import assert from 'node:assert/strict';
import test from 'node:test';
import { forecast, historyLine, historySeries, upcomingResets } from '../../../src/features/quota/quota.history.ts';

const quota = (id: string, remaining_percent: number) => ({ id, label: id.toUpperCase(), remaining_percent });

test('readings group into one series per quota on a fixed percent scale', () => {
  const series = historySeries([
    { minute: 100, quotas: [quota('weekly', 100)] },
    { minute: 130, quotas: [quota('weekly', 50), quota('daily', 0)] },
  ]);
  assert.deepEqual(series.map((entry) => [entry.id, entry.readings.length]), [['weekly', 2], ['daily', 1]]);
  assert.equal(historyLine(series[0].readings), '0.00,0.00 100.00,20.00');
});

const series = (readings: Array<[number, number]>, resetAt: number | null = null) =>
  ({ id: 'q', label: 'Q', resetAt, readings: readings.map(([minute, remaining]) => ({ minute, remaining })) });

test('the forecast projects the rate since the last reset', () => {
  const draining = series([[0, 10], [15, 100], [45, 90], [75, 80]]);
  assert.deepEqual(forecast(draining, 75), { kind: 'runsOut', hoursLeft: 4 });
  assert.deepEqual(forecast({ ...draining, resetAt: 100 * 60 }, 75), { kind: 'lasts', hoursLeft: 4 });
  assert.deepEqual(forecast(series([[0, 50], [30, 50], [90, 50]]), 90), { kind: 'steady' });
  assert.deepEqual(forecast(series([[0, 50], [15, 40]]), 15), { kind: 'unknown' });
});

test('upcoming resets are sorted and skip past and uncapped quotas', () => {
  const views = [{ provider: { name: 'P' }, accountViews: [{ account: { name: 'A' }, quotas: [
    { label: 'later', reset_at: 500 }, { label: 'past', reset_at: 10 }, { label: 'free', reset_at: 200, uncapped: true }, { label: 'soon', reset_at: 150 },
  ] }] }];
  assert.deepEqual(upcomingResets(views, 100).map((reset) => reset.label), ['soon', 'later']);
});
