import { render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardOverviewPage from '../../src/features/overview/DashboardOverviewPage.svelte';
import { overviewApi } from '../../src/lib/api';
import { statisticsFixture } from './support/statistics';
import type { DashboardPayload, Overview, Translate } from '../../src/lib/types';
import { get } from 'svelte/store';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const overviewFixture: Overview = { provider_count: 2, combo_count: 3, route_count: 3, api_key_count: 4, enabled_api_key_count: 3, proxy_count: 1, enabled_proxy_count: 1, request_count: 987, dropped_request_logs: 0, uptime_seconds: 1234 };

function payload(overrides: Partial<DashboardPayload> = {}): DashboardPayload {
  return {
    overview: overviewFixture,
    statistics: statisticsFixture({ total_requests: 23, logged_requests: 40 }),
    recent_requests: [],
    providers: [],
    combo_names: [],
    settings: { host: '127.0.0.1', port: 8686 },
    ...overrides,
  };
}

function renderPage() { return render(DashboardOverviewPage, { props: { tr, locale: 'en', onNavigate: () => {}, onConnectionChange: () => {}, onProviderCountChange: () => {}, onGatewayAddressChange: () => {} } }); }
function setupApi(p: DashboardPayload = payload()) {
  return vi.spyOn(overviewApi, 'dashboard').mockResolvedValue(p);
}
afterEach(() => vi.restoreAllMocks());
function cardText(heading: HTMLElement): string { return heading.parentElement?.textContent ?? ''; }
describe('overview data sources', () => {
  test('loads via one aggregate payload and shows logical request total', async () => {
    const dashboard = setupApi(); renderPage();
    const heading = await screen.findByRole('heading', { name: 'Requests' });
    expect(cardText(heading)).toContain('23');
    expect(cardText(heading)).not.toContain('987');
    expect(dashboard).toHaveBeenCalledWith('1d');
  });
  test('does not render fabricated zero data on failure', async () => {
    vi.spyOn(overviewApi, 'dashboard').mockRejectedValue(new Error('offline')); renderPage();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Could not load overview' })).toBeTruthy());
    expect(screen.queryByRole('heading', { name: 'Requests' })).toBeNull();
  });
  test('marks incomplete retained history', async () => {
    setupApi(payload({ statistics: statisticsFixture({ total_requests: 23, logged_requests: 9, status_history_incomplete: true }) })); renderPage();
    expect(cardText(await screen.findByRole('heading', { name: 'Requests' }))).toContain('23');
    expect(await screen.findByText('Telemetry partially available')).toBeTruthy();
  });
  test('renders five core KPI cards', async () => {
    setupApi(); renderPage();
    await screen.findByRole('heading', { name: 'Requests' });
    expect(document.querySelector('.core-kpis')!.querySelectorAll('.core-kpi').length).toBe(5);
  });
  test('shows p95 latency with average as secondary', async () => {
    setupApi(payload({ statistics: statisticsFixture({ average_latency_ms: 300, latency: { average_ms: 300, p50_ms: 250, p50_is_floor: false, p95_ms: 1900, p95_is_floor: false, p99_ms: 2500, p99_is_floor: false, open_ended: false, bucket_bounds_ms: [], buckets: [], samples: 23 } }) })); renderPage();
    const card = cardText(await screen.findByRole('heading', { name: 'Gateway latency' }));
    expect(card).toContain('1,900');
    expect(card).toContain('p95');
    expect(card).toContain('300');
  });
  test('zero requests shows success rate as — not a red 0%', async () => {
    setupApi(payload({ statistics: statisticsFixture({ total_requests: 0, successes: 0, failures: 0, success_rate: 0, logged_requests: 0 }) })); renderPage();
    const card = cardText(await screen.findByRole('heading', { name: 'Success Rate' }));
    expect(card).toContain('—');
    expect(card).not.toContain('0%');
  });
  test('cost incomplete shows reported-so-far instead of a fake total', async () => {
    setupApi(payload({ statistics: statisticsFixture({ cost: { cost_micro_usd: null, cost_reported_micro_usd: 125000, cost_events: 3, missing_cost_events: 2, requests: 5 } as never }) })); renderPage();
    await screen.findByRole('heading', { name: 'Requests' });
    const kpis = document.querySelector('.core-kpis')!.textContent ?? '';
    expect(kpis).toContain('Cost not fully reported');
    expect(kpis).toContain('0.125');
  });
  test('cost complete shows the total', async () => {
    setupApi(payload({ statistics: statisticsFixture({ cost: { cost_micro_usd: 2000000, cost_reported_micro_usd: 2000000, cost_events: 5, missing_cost_events: 0, requests: 5 } as never }) })); renderPage();
    await screen.findByRole('heading', { name: 'Requests' });
    const kpis = document.querySelector('.core-kpis')!.textContent ?? '';
    expect(kpis).toContain('Total cost');
  });
  test('quickstart appears from install state regardless of selected range', async () => {
    setupApi(payload({
      overview: { ...overviewFixture, provider_count: 0, combo_count: 0, request_count: 0 },
      statistics: statisticsFixture({ total_requests: 0, logged_requests: 0 }),
    })); renderPage();
    expect(await screen.findByText('Quickstart setup guide')).toBeTruthy();
  });
  test('quickstart step 3 stays done when the selected window is empty but requests exist overall', async () => {
    setupApi(payload({
      overview: { ...overviewFixture, provider_count: 1, combo_count: 1, request_count: 42 },
      statistics: statisticsFixture({ total_requests: 0, logged_requests: 0 }),
    })); renderPage();
    await screen.findByRole('heading', { name: 'Requests' });
    expect(screen.queryByText('Quickstart setup guide')).toBeNull();
  });
  test('token donut legend reports cached separately without a third slice double-counting input', async () => {
    setupApi(payload({
      statistics: statisticsFixture({ total_requests: 10, logged_requests: 10, input_tokens: 1000, output_tokens: 500, cached_tokens: 300, cache_ratio: 30 }),
    })); renderPage();
    await screen.findByRole('heading', { name: 'Requests' });
    const legend = document.querySelector('.chart-grid')?.textContent ?? '';
    expect(legend).toContain('Cached tokens');
    expect(legend).toContain('300');
    const donutCircles = document.querySelectorAll('.chart-grid .donut circle[stroke-dasharray]').length;
    // Two token slices + three status slices + three provider slices = 8 arcs.
    expect(donutCircles).toBe(8);
  });
  test('gateway endpoint includes http scheme', async () => {
    setupApi(); renderPage();
    await screen.findByRole('heading', { name: 'Requests' });
    expect(screen.getAllByText('http://127.0.0.1:8686/v1').length).toBeGreaterThan(0);
  });
  test('degraded provider offers a failed-requests drill-down', async () => {
    const { pendingRequestFilter } = await import('../../src/lib/dashboard-ui');
    const onNavigate = vi.fn();
    setupApi(payload({
      providers: [{ id: 'bad', name: 'Bad', enabled: true, invalid_api_key_count: 1 }],
      statistics: statisticsFixture({ total_requests: 20, logged_requests: 20, providers: { rows: [{ provider: 'bad', requests: 20, successes: 2, success_rate: 10, average_latency_ms: 100, input_tokens: 0, output_tokens: 0, cost_micro_usd: null, cost_reported_micro_usd: 0, cost_events: 0, missing_cost_events: 20 }], truncated: false } }),
    }));
    render(DashboardOverviewPage, { props: { tr, locale: 'en', onNavigate, onConnectionChange: () => {}, onProviderCountChange: () => {}, onGatewayAddressChange: () => {} } });
    const action = await screen.findByRole('button', { name: /View failed requests/ });
    action.click();
    expect(onNavigate).toHaveBeenCalledWith('requests');
    expect(get(pendingRequestFilter)).toEqual({ status: 'failure' });
  });
});
