import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardOverviewPageSolid from '../../../src/features/overview/DashboardOverviewPage';
import { comboApi, overviewApi, providerApi, requestApi, settingsApi, statisticsApi } from '../../../src/lib/api';
import type { Overview } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const overviewFixture: Overview = { provider_count: 2, combo_count: 3, route_count: 3, request_count: 987, dropped_request_logs: 0, uptime_seconds: 1234 };

function renderPage(statisticsImpl: () => Promise<ReturnType<typeof statisticsFixture>>) {
  vi.spyOn(overviewApi, 'overview').mockResolvedValue(overviewFixture);
  vi.spyOn(statisticsApi, 'statistics').mockImplementation(statisticsImpl);
  vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], next_cursor: null, page_size: 50 });
  vi.spyOn(settingsApi, 'settings').mockResolvedValue({ host: '127.0.0.1', port: 8686 });
  vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
  vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
  return renderSolid(DashboardOverviewPageSolid, { tr, locale: 'en', onNavigate: () => {}, onConnectionChange: () => {}, onProviderCountChange: () => {}, onGatewayAddressChange: () => {} });
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('telemetry warning notice', () => {
  test('is an accessible alert with icon, actions and countdown', async () => {
    const partial = statisticsFixture({ total_requests: 23, logged_requests: 9, status_history_incomplete: true });
    renderPage(() => Promise.resolve(partial));
    const title = await screen.findByText('Telemetry partially available');
    const banner = title.closest('.overview-notice') as HTMLElement;
    expect(banner).toBeTruthy();
    expect(banner.getAttribute('role')).toBe('alert');
    expect(banner.getAttribute('aria-live')).toBe('polite');
    expect(banner.querySelector('svg')).toBeTruthy();
    expect(banner.querySelector('.notice-retry')).toBeTruthy();
    expect(banner.querySelector('.notice-dismiss')?.getAttribute('aria-label')).toBe('Dismiss warning');
    expect(banner.textContent).toContain('Auto-dismiss in 30s');
  });

  test('shows a disabled loading state while retrying', async () => {
    const partial = statisticsFixture({ total_requests: 23, logged_requests: 9, status_history_incomplete: true });
    let calls = 0;
    renderPage(() => { calls += 1; return calls === 1 ? Promise.resolve(partial) : new Promise(() => {}); });
    await screen.findByText('Telemetry partially available');
    const retry = screen.getByRole('button', { name: 'Retry now' }) as HTMLButtonElement;
    await fireEvent.click(retry);
    await waitFor(() => expect(retry.disabled).toBe(true));
    expect(retry.textContent).toContain('Retrying…');
  });
});
