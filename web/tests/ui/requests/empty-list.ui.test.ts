import { waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardRequestsPage from '../../../src/features/requests/DashboardRequestsPage';
import { overviewApi, providerApi, requestApi, statisticsApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('requests page', () => {
  test('an empty request list does not mount a detail drawer', async () => {
    vi.spyOn(overviewApi, 'streamRequestLive').mockImplementation(async () => {});
    const requests = vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], next_cursor: null, page_size: 50 });
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture());
    render(DashboardRequestsPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
    await waitFor(() => expect(requests).toHaveBeenCalled());
    expect(document.querySelector('dialog.request-detail-drawer')).toBeNull();
  });
});
