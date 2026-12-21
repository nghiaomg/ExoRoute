import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, expect, test, vi } from 'vitest';
import OverviewTrafficChart from '../../src/features/overview/OverviewTrafficChart.svelte';
import { statisticsApi } from '../../src/lib/api';
import type { Provider, TrafficSeries } from '../../src/lib/types';

const starts = [1760000000, 1760003600];
const segments = [
  { model: 'gpt-test', provider: 'a', points: [{ requests: 2, tokens: 20 }, { requests: 1, tokens: 10 }] },
  { model: 'gpt-test', provider: 'b', points: [{ requests: 3, tokens: 100 }, { requests: 0, tokens: 0 }] },
];
const series: TrafficSeries = { starts, requests: segments, tokens: [...segments].reverse(), truncated: false };
const providers = ['a', 'b'].map((id) => ({ id, name: `Provider ${id.toUpperCase()}` }) as Provider);

function setup() {
  const traffic = vi.spyOn(statisticsApi, 'traffic').mockResolvedValue(series);
  render(OverviewTrafficChart, { props: { tr: (key) => key, locale: 'en', providers, revision: null } });
  return traffic;
}

afterEach(() => vi.restoreAllMocks());

test('stacks provider-qualified models and changes units without reloading', async () => {
  const traffic = setup();
  expect(await screen.findByText('gpt-test - Provider A')).toBeTruthy();
  expect(screen.getByText('gpt-test - Provider B')).toBeTruthy();
  const requests = screen.getByRole('button', { name: /: 5 Requests$/ });
  expect(requests.querySelectorAll('span')).toHaveLength(2);
  await fireEvent.click(screen.getByRole('tab', { name: 'Tokens' }));
  const tokens = screen.getByRole('button', { name: /: 120 Tokens$/ });
  await fireEvent.click(tokens);
  expect(screen.getByText('100')).toBeTruthy();
  expect(traffic).toHaveBeenCalledOnce();
});

test('loads the selected range and submits both custom endpoints', async () => {
  const traffic = setup();
  await screen.findByText('gpt-test - Provider A');
  for (const range of ['1H', '7D', '30D', '90D']) {
    await fireEvent.click(screen.getByRole('button', { name: range }));
    await waitFor(() => expect(traffic).toHaveBeenLastCalledWith({ range }, expect.any(AbortSignal)));
  }
  await fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
  const from = '2025-03-01T10:00';
  const to = '2025-03-01T12:00';
  await fireEvent.input(screen.getByLabelText('Start date'), { target: { value: from } });
  await fireEvent.input(screen.getByLabelText('End date'), { target: { value: to } });
  await fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(traffic).toHaveBeenLastCalledWith({ start: Date.parse(from) / 1000, end: Date.parse(to) / 1000 }, expect.any(AbortSignal)));
});
