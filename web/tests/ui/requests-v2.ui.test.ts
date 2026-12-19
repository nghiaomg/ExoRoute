import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardRequestsPage from '../../src/features/requests/DashboardRequestsPage.svelte';
import { overviewApi, providerApi, requestApi, statisticsApi } from '../../src/lib/api';
import type { RequestLog } from '../../src/lib/types';
import type { Translate } from '../../src/lib/format';
import { statisticsFixture } from './support/statistics';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const rows: RequestLog[] = [
  { id: 'a', model: 'openai/gpt-5', provider_id: 'p1', api_key_id: 'k1', api_key_name: 'Main key', client_protocol: 'chat_completions', created_at: new Date().toISOString(), status: 200, duration_ms: 120 },
  { id: 'b', model: 'anthropic/claude', provider_id: 'p2', created_at: new Date().toISOString(), status: 500, duration_ms: 640 },
];

function setup() {
  vi.spyOn(overviewApi, 'streamRequestLive').mockImplementation(async () => {});
  vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: rows, next_cursor: null, page_size: 50 });
  vi.spyOn(providerApi, 'providers').mockResolvedValue([
    { id: 'p1', name: 'OpenAI', adapter_id: 'openai', base_url: 'https://openai.test', enabled: true, auth_type: 'bearer', preferred_protocol: 'chat_completions', supported_protocols: ['chat_completions'] },
  ]);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({ total_requests: 2 }));
  return render(DashboardRequestsPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
}

afterEach(() => vi.restoreAllMocks());

describe('v2 requests list', () => {
  test('renders the sketch toolbar, table and pagination', async () => {
    const { container } = setup();
    await screen.findByText('openai/gpt-5');
    expect(container.querySelector('.req-toolbar')).not.toBeNull();
    expect(container.querySelector('table.req-table')).not.toBeNull();
    expect(container.querySelector('.pagination .page-num')).not.toBeNull();
    expect(container.querySelector('.status-code.badge--ok')).not.toBeNull();
  });

  test('live toggle and active filter chips reflect state', async () => {
    const { container } = setup();
    await screen.findByText('openai/gpt-5');
    const live = screen.getByRole('button', { name: 'Live' }) as HTMLButtonElement;
    expect(live.getAttribute('aria-pressed')).toBe('true');
    await fireEvent.click(live);
    expect(live.getAttribute('aria-pressed')).toBe('false');

    await fireEvent.change(screen.getByLabelText('Filter by model'), { target: { value: 'anthropic/claude' } });
    await waitFor(() => expect(container.querySelectorAll('tbody tr').length).toBe(1));
    expect(container.querySelector('.active-filters .filter-chip')).not.toBeNull();
  });
});
