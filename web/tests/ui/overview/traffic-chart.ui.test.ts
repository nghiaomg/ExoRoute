import { fireEvent, screen, within } from '@testing-library/dom';
import { afterEach, expect, test, vi } from 'vitest';
import OverviewTrafficChartSolid from '../../../src/features/overview/OverviewTrafficChart';
import { statisticsApi } from '../../../src/lib/api';
import type { Provider, TrafficSeries } from '../../../src/lib/types';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const starts = [1760000000, 1760003600];
const segments = [
  { model: 'gpt-test', provider: 'a', points: [{ requests: 2, tokens: 20 }, { requests: 1, tokens: 10 }] },
  { model: 'gpt-test', provider: 'b', points: [{ requests: 3, tokens: 100 }, { requests: 0, tokens: 0 }] },
];
const series: TrafficSeries = { starts, requests: segments, tokens: [...segments].reverse(), truncated: false };
const providers = ['a', 'b'].map((id) => ({ id, name: `Provider ${id.toUpperCase()}` }) as Provider);

function setup() {
  const traffic = vi.spyOn(statisticsApi, 'traffic').mockResolvedValue(series);
  renderSolid(OverviewTrafficChartSolid, { tr: (key) => key, locale: 'en', providers, revision: null, selection: { range: '24H' } });
  return traffic;
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

test('stacks provider-qualified models and changes units without reloading', async () => {
  const traffic = setup();
  expect(await screen.findByText('gpt-test - Provider A')).toBeTruthy();
  expect(screen.getByText('gpt-test - Provider B')).toBeTruthy();
  const requests = screen.getByRole('button', { name: /: 5 Requests$/ });
  expect(requests.querySelectorAll('span')).toHaveLength(2);
  await fireEvent.click(screen.getByRole('tab', { name: 'Tokens' }));
  const tokens = screen.getByRole('button', { name: /: 120 Tokens$/ });
  await fireEvent.click(tokens);
  expect(within(screen.getByRole('table')).getByText('100')).toBeTruthy();
  await fireEvent.keyDown(tokens, { key: 'Escape' });
  expect(screen.queryByRole('table')).toBeNull();
  expect(traffic).toHaveBeenCalledOnce();
});

test('shows only contributing models on hover and clears on pointer leave', async () => {
  setup();
  const bucket = await screen.findByRole('button', { name: /: 1 Requests$/ });
  await fireEvent.pointerEnter(bucket);
  const table = screen.getByRole('table');
  expect(within(table).getByRole('rowheader', { name: 'gpt-test - Provider A' })).toBeTruthy();
  expect(within(table).getByRole('cell', { name: '1' })).toBeTruthy();
  expect(within(table).queryByText('gpt-test - Provider B')).toBeNull();
  await fireEvent.pointerLeave(bucket);
  expect(screen.queryByRole('table')).toBeNull();
});
