import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ApiKeyDetailPage from '../../../src/features/api-keys/ApiKeyDetailPage';
import { apiKeyApi, requestApi } from '../../../src/lib/api';
import type { GatewayApiKey } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const key: GatewayApiKey = { id: 'key-detail', name: 'cloud', enabled: true, created_at: '2026-11-10 17:43:00', last_used_at: '2026-11-17 19:54:00' };
const stats = statisticsFixture({
  total_requests: 2083, successes: 2068, failures: 15, success_rate: 99.28,
  input_tokens: 12000, output_tokens: 4000, cached_tokens: 3000,
  models: { top: [{ id: 'gpt-4o', label: 'gpt-4o', requests: 1800, percentage: 86.4 }], others: 283 },
  providers: { rows: [], truncated: false },
  series: { points: [{ start: '2026-11-18 00:00:00', requests: 30, successes: 29, failures: 1, input_tokens: 10, output_tokens: 5, average_latency_ms: 100, cost_micro_usd: null, cost_reported_micro_usd: 0, cost_events: 0, missing_cost_events: 0 }], bucket_seconds: 3600, truncated: false },
}) as never;

function renderPage() {
  return render(ApiKeyDetailPage, { props: {
    apiKey: key, keyId: key.id, loading: false, error: '', tr, locale: 'en',
    actions: { onBack: vi.fn(), onEdit: vi.fn(), onToggle: vi.fn(), onNavigate: vi.fn(), onRetry: vi.fn() },
  } });
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('API key detail page', () => {
  test('renders the usage metrics and the outcome/token panels', async () => {
    const load = vi.spyOn(apiKeyApi, 'apiKeyStatistics').mockResolvedValue(stats);
    vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], next_cursor: null, page_size: 50 });
    renderPage();

    expect(await screen.findByText('API key usage')).toBeTruthy();
    expect(screen.getAllByText('2,083').length).toBeGreaterThan(0);
    expect(screen.getByText('Request outcomes')).toBeTruthy();
    expect(screen.getByText('Token usage')).toBeTruthy();
    expect(screen.getByText('Cached tokens')).toBeTruthy();
    expect(load).toHaveBeenCalledWith('key-detail', '1d', expect.anything());
  });

  test('range buttons reload statistics', async () => {
    const load = vi.spyOn(apiKeyApi, 'apiKeyStatistics').mockResolvedValue(stats);
    vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], next_cursor: null, page_size: 50 });
    renderPage();
    await screen.findByText('API key usage');
    const range = screen.getByRole('button', { name: '7 days' });
    await waitFor(() => expect((range as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(range);
    await waitFor(() => expect(load).toHaveBeenCalledWith('key-detail', '7d', expect.anything()));
  });

  test('lists the per-model requests with a total row', async () => {
    vi.spyOn(apiKeyApi, 'apiKeyStatistics').mockResolvedValue(stats);
    vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], next_cursor: null, page_size: 50 });
    renderPage();
    expect(await screen.findByText('gpt-4o')).toBeTruthy();
    expect(screen.getByText('86.4%')).toBeTruthy();
    expect(screen.getByText('Others')).toBeTruthy();
    expect(screen.getByText('Total requests')).toBeTruthy();
  });

  test('renders a safe empty state when statistics fail', async () => {
    vi.spyOn(apiKeyApi, 'apiKeyStatistics').mockRejectedValue(new Error('offline'));
    vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], next_cursor: null, page_size: 50 });
    renderPage();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Request outcomes')).toBeNull();
  });
});
