import { fireEvent, screen, waitFor, within } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardOverviewPageSolid from '../../../src/features/overview/DashboardOverviewPage';
import { apiKeyApi, comboApi, overviewApi, providerApi, requestApi, settingsApi, statisticsApi } from '../../../src/lib/api';
import { statisticsFixture } from '../support/statistics';
import type { Overview } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';
const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const overviewFixture: Overview = { provider_count: 2, combo_count: 3, route_count: 3, request_count: 987, dropped_request_logs: 0, uptime_seconds: 1234 };
function renderPage() {
  return renderSolid(DashboardOverviewPageSolid, { tr, locale: 'en', onNavigate: () => {}, onConnectionChange: () => {}, onProviderCountChange: () => {}, onGatewayAddressChange: () => {} });
}
function setupApi(statistics = statisticsFixture({ total_requests: 23, logged_requests: 40 })) {
  vi.spyOn(overviewApi, 'overview').mockResolvedValue(overviewFixture);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statistics);
  vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], next_cursor: null, page_size: 50 });
  vi.spyOn(settingsApi, 'settings').mockResolvedValue({ host: '127.0.0.1', port: 8686 });
  vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
  vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
  return vi.spyOn(apiKeyApi, 'allApiKeys');
}
function metricValue(label: string): string {
  const metric = Array.from(document.querySelectorAll('dl.metrics .metric')).find((node) => node.querySelector('dt')?.textContent?.trim() === label);
  return metric?.querySelector('dd')?.textContent?.trim() ?? '';
}
afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });
describe('overview data sources', () => {
  test('shows logical request total, not retained log rows', async () => {
    const keys = setupApi(); renderPage();
    await waitFor(() => expect(metricValue('Requests')).toBe('23'));
    expect(document.body.textContent).not.toContain('987');
    expect(keys).not.toHaveBeenCalled();
  });
  test('uses the header range for statistics and traffic, including validated custom dates', async () => {
    setupApi();
    const traffic = vi.spyOn(statisticsApi, 'traffic').mockResolvedValue({ starts: [], requests: [], tokens: [], truncated: false });
    renderPage();
    const header = await screen.findByRole('group', { name: 'Time range' });
    expect(screen.getAllByRole('group', { name: 'Time range' })).toHaveLength(1);
    expect(header.parentElement?.querySelector('time')).not.toBeNull();
    expect(header.parentElement?.textContent).toContain('Refresh');
    expect(traffic).toHaveBeenLastCalledWith({ range: '24H' }, expect.any(AbortSignal));
    for (const [range, stats] of [['7D', '7d'], ['30D', '30d']]) {
      await fireEvent.click(within(header).getByRole('button', { name: range }));
      await waitFor(() => expect(traffic).toHaveBeenLastCalledWith({ range }, expect.any(AbortSignal)));
      expect(statisticsApi.statistics).toHaveBeenLastCalledWith(stats);
    }
    for (const range of ['1H', '90D']) {
      await fireEvent.click(within(header).getByRole('button', { name: range }));
      await waitFor(() => expect(traffic).toHaveBeenLastCalledWith({ range }, expect.any(AbortSignal)));
      expect(metricValue('Requests')).toBe('');
    }
    await fireEvent.click(within(header).getByRole('button', { name: 'Custom' }));
    expect(statisticsApi.statistics).toHaveBeenCalledTimes(3);
    const from = '2025-03-01T10:00';
    const to = '2025-03-01T12:00';
    const callsBeforeInvalidRange = traffic.mock.calls.length;
    await fireEvent.input(screen.getByLabelText('Start date'), { target: { value: to } });
    await fireEvent.input(screen.getByLabelText('End date'), { target: { value: from } });
    await fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('alert').textContent).toContain('Select a past range');
    expect(traffic.mock.calls.length).toBe(callsBeforeInvalidRange);
    await fireEvent.input(screen.getByLabelText('Start date'), { target: { value: from } });
    await fireEvent.input(screen.getByLabelText('End date'), { target: { value: to } });
    await fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(traffic).toHaveBeenLastCalledWith({ start: Date.parse(from) / 1000, end: Date.parse(to) / 1000 }, expect.any(AbortSignal)));
  });
  test('does not render fabricated zero data on failure', async () => {
    setupApi(); vi.spyOn(statisticsApi, 'statistics').mockRejectedValue(new Error('offline')); renderPage();
    await waitFor(() => expect(screen.getByText('Could not load overview')).toBeTruthy());
    expect(document.querySelector('dl.metrics')).toBeNull();
  });
  test('marks incomplete retained history', async () => {
    setupApi(statisticsFixture({ total_requests: 23, logged_requests: 9, status_history_incomplete: true })); renderPage();
    await waitFor(() => expect(metricValue('Requests')).toBe('23'));
    expect(await screen.findByText('Telemetry partially available')).toBeTruthy();
  });
  test('renders four core metrics', async () => {
    setupApi(); renderPage();
    await waitFor(() => expect(metricValue('Requests')).toBe('23'));
    expect(document.querySelectorAll('dl.metrics > .metric').length).toBe(4);
  });
  test('latency above target shows grouped digits', async () => {
    setupApi(statisticsFixture({ average_latency_ms: 17912, latency: { p50_ms: 17912, p95_ms: 19000 } as never })); renderPage();
    await waitFor(() => expect(metricValue('Gateway latency')).toContain('17,912'));
  });
  test('recent requests panel appears in zero state', async () => {
    setupApi(statisticsFixture({ total_requests: 0 })); renderPage();
    expect(await screen.findByText('Recent requests')).toBeTruthy();
  });
  test('gateway endpoint includes http scheme', async () => {
    setupApi(); renderPage();
    await waitFor(() => expect(metricValue('Requests')).toBe('23'));
    expect(screen.getAllByText(`${window.location.origin}/v1`).length).toBeGreaterThan(0);
  });
});
