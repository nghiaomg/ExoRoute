import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import DashboardRequestsPage from '../../../src/features/requests/DashboardRequestsPage';
import { overviewApi, providerApi, requestApi, statisticsApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key) => key;
type LiveHandler = Parameters<typeof overviewApi.streamRequestLive>[0];
type LiveEvent = Parameters<LiveHandler>[0];

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanupSolid(); vi.useRealTimers(); vi.restoreAllMocks(); });

async function mountPage() {
  let emit: LiveHandler = () => {};
  vi.spyOn(overviewApi, 'streamRequestLive').mockImplementation(async (onEvent) => { emit = onEvent; });
  vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], next_cursor: null, page_size: 50 });
  vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
  const statistics = vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture());
  const { unmount } = render(DashboardRequestsPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
  await vi.advanceTimersByTimeAsync(4000);
  statistics.mockClear();
  const finish = () => emit({ type: 'finished', live_id: 'live-1' } as LiveEvent);
  return { finish, statistics, unmount };
}

describe('statistics follow live requests', () => {
  test('a burst of finished requests reloads the statistics once', async () => {
    const { finish, statistics } = await mountPage();
    finish();
    finish();
    await vi.advanceTimersByTimeAsync(4000);
    expect(statistics).toHaveBeenCalledTimes(1);
  });

  test('leaving the page cancels the pending reload', async () => {
    const { finish, statistics, unmount } = await mountPage();
    finish();
    unmount();
    await vi.advanceTimersByTimeAsync(4000);
    expect(statistics).not.toHaveBeenCalled();
  });
});
