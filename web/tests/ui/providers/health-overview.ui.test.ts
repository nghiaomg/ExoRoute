import { fireEvent, render, screen, within } from '../support/ui-testing-library';
import { afterEach, expect, test, vi } from 'vitest';
import ProviderDetailRoutePage from '../../../src/features/providers/detail/ProviderDetailRoutePage';
import { comboApi, providerApi, statisticsApi } from '../../../src/lib/api';
import type { Provider, ProviderBreakdown } from '../../../src/lib/types';
import { statisticsFixture } from '../support/statistics';

const provider: Provider = {
  id: 'relay', adapter_id: 'generic', name: 'Relay', base_url: 'https://example.com/v1',
  enabled: true, auth_type: 'bearer', preferred_protocol: 'chat_completions',
  supported_protocols: ['chat_completions'],
};

const row: ProviderBreakdown = {
  provider: 'relay', requests: 85, successes: 80, success_rate: 94.12, average_latency_ms: 420,
  input_tokens: 300, output_tokens: 100, cost_events: 0, missing_cost_events: 85,
  cost_micro_usd: null, cost_reported_micro_usd: 0,
};

function renderOverview() {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
  vi.spyOn(providerApi, 'providers').mockResolvedValue([provider]);
  return render(ProviderDetailRoutePage, { props: {
    page: `provider-detail:${provider.id}`, tr: (key) => key, locale: 'en', onNavigate: () => {},
  } });
}

afterEach(() => vi.restoreAllMocks());

test('shows actual results for this provider and removes the placeholder overview sections', async () => {
  const request = vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({
    providers: { rows: [{ ...row, provider: 'other', requests: 15, successes: 15 }, row], truncated: false },
  }));
  renderOverview();
  const health = within(await screen.findByRole('region', { name: 'Health (24h)' }));
  expect(await health.findByText('94.1%')).toBeTruthy();
  for (const count of ['85', '80', '5']) expect(health.getByText(count)).toBeTruthy();
  for (const label of ['Recent requests', 'Quota']) expect(screen.queryByRole('region', { name: label })).toBeNull();
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith('1d', expect.any(AbortSignal));
});

test('allows retry and distinguishes partial data from confirmed no traffic', async () => {
  const request = vi.spyOn(statisticsApi, 'statistics')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(statisticsFixture({ providers: { rows: [], truncated: true } }));
  renderOverview();
  const health = within(await screen.findByRole('region', { name: 'Health (24h)' }));
  expect((await health.findByRole('alert')).textContent).toContain('Could not load requests.');
  await fireEvent.click(health.getByRole('button', { name: 'Retry' }));
  expect(await health.findByText('No data in this window')).toBeTruthy();
  expect(health.getByText('Partial data')).toBeTruthy();
  expect(health.queryByText('No requests recorded yet')).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});

test('shows a loading state and aborts the request when leaving the provider', async () => {
  const request = vi.spyOn(statisticsApi, 'statistics').mockImplementation(() => new Promise(() => {}));
  const { unmount } = renderOverview();
  const health = within(await screen.findByRole('region', { name: 'Health (24h)' }));
  expect(health.getByRole('status').textContent).toContain('Loading');
  expect(request.mock.calls[0]?.[1]?.aborted).toBe(false);
  unmount();
  expect(request.mock.calls[0]?.[1]?.aborted).toBe(true);
});

test('shows the empty state when complete telemetry has no row for this provider', async () => {
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture());
  renderOverview();
  const health = within(await screen.findByRole('region', { name: 'Health (24h)' }));
  expect(await health.findByText('No requests recorded yet')).toBeTruthy();
  expect(health.queryByText('Partial data')).toBeNull();
});
