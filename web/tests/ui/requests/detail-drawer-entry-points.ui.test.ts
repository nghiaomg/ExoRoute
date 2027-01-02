import { fireEvent, screen } from '@testing-library/dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import DashboardRequestsPage from '../../../src/features/requests/DashboardRequestsPage';
import OverviewRequestsSolid from '../../../src/features/overview/OverviewRequests';
import { overviewApi, providerApi, requestApi, statisticsApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import type { RequestLog } from '../../../src/lib/types';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const row: RequestLog = {
  id: 'req-shared',
  request_id: 'req-shared',
  model: 'hy4-flash',
  route_alias: 'ocg/hy4-flash',
  provider_id: 'p-open',
  api_key_name: 'nomg',
  status: 200,
  duration_ms: 9800,
  input_tokens: 120,
  output_tokens: 80,
  created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
};

function structure(dialog: Element) {
  return {
    title: dialog.querySelector('.drawer-header h2')?.textContent?.trim(),
    tabs: Array.from(dialog.querySelectorAll('[role="tab"]'), (tab) => tab.textContent?.trim()),
    info: dialog.querySelector('.field-label')?.textContent?.trim(),
    fields: Array.from(dialog.querySelectorAll('.kv dt'), (dt) => dt.textContent?.trim()),
    json: dialog.querySelector('.json-block')?.textContent?.trim(),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-12-19T20:00:00Z'));
});

afterEach(() => {
  cleanupSolid();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('request detail drawer entry points', () => {
  test('overview and requests open the same detail drawer', async () => {
    vi.spyOn(overviewApi, 'streamRequestLive').mockImplementation(async () => {});
    vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [row], next_cursor: null, page_size: 50 });
    vi.spyOn(providerApi, 'providers').mockResolvedValue([{ id: 'p-open', name: 'OpenCode Go' } as never]);
    vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture());

    const requests = render(DashboardRequestsPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
    await vi.waitFor(() => expect(requests.container.querySelector('tbody tr[data-clickable]')).not.toBeNull());
    expect(document.querySelector('dialog.request-detail-drawer')).toBeNull();
    await fireEvent.click(requests.container.querySelector('tbody tr[data-clickable]') as HTMLElement);
    const requestsDrawer = structure(await screen.findByRole('dialog', { name: 'Request detail' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true }));
    await vi.waitFor(() => expect(document.querySelector('dialog.request-detail-drawer')).toBeNull());
    requests.unmount();

    const overview = renderSolid(OverviewRequestsSolid, { tr, locale: 'en', requests: [row], onNavigate: vi.fn() });
    expect(document.querySelector('dialog.request-detail-drawer')).toBeNull();
    await fireEvent.click(overview.querySelector('tbody tr[data-clickable]') as HTMLElement);
    const overviewDialog = await screen.findByRole('dialog', { name: 'Request detail' });
    const overviewDrawer = structure(overviewDialog);
    await fireEvent(overviewDialog, new Event('cancel', { cancelable: true }));
    await vi.waitFor(() => expect(document.querySelector('dialog.request-detail-drawer')).toBeNull());
    cleanupSolid();

    expect(overviewDrawer).toEqual(requestsDrawer);
  });
});
