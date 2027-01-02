import { screen, waitFor } from '@testing-library/dom';
import { afterEach, expect, test, vi } from 'vitest';
import ApiKeyDetailPage from '../../../src/features/api-keys/ApiKeyDetailPage';
import { apiKeyApi, requestApi } from '../../../src/lib/api';
import type { GatewayApiKey } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const key: GatewayApiKey = {
  id: 'key-detail', name: 'cloud', enabled: true, created_at: '2026-11-10 17:43:00',
  last_used_at: '2026-11-17 19:54:00', max_cost_micro_usd: 5_000_000, spent_cost_micro_usd: 2_500_000,
  allowed_provider_ids: ['p1'], allowed_models: ['gpt-4o'],
};
const stats = statisticsFixture({
  total_requests: 100, successes: 95, failures: 5, success_rate: 95,
  input_tokens: 1000, output_tokens: 200, cached_tokens: 100,
  models: { top: [{ id: 'gpt-4o', label: 'gpt-4o', requests: 80, percentage: 80 }], others: 20 },
  providers: { rows: [], truncated: false },
}) as never;

function renderPage() {
  return render(ApiKeyDetailPage, {
    props: {
      apiKey: key, keyId: key.id, loading: false, error: '', tr, locale: 'en',
      actions: { onBack: vi.fn(), onEdit: vi.fn(), onToggle: vi.fn(), onNavigate: vi.fn(), onRetry: vi.fn() },
    },
  });
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

  test('renders kpi cards, scope and limits panels', async () => {
    vi.spyOn(apiKeyApi, 'apiKeyStatistics').mockResolvedValue(stats);
    vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], next_cursor: null, page_size: 50 });
    const { container } = renderPage();
    await screen.findByText('API key usage');
    expect(container.querySelectorAll('dl > div').length).toBeGreaterThanOrEqual(4);
    expect(container.querySelector('[aria-labelledby="detail-scope-title"]')).not.toBeNull();
    expect(container.querySelector('[aria-labelledby="detail-limits-title"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Copy prefix' })).toBeTruthy();
  });

  test('shows recent requests without duplicating model names', async () => {
    vi.spyOn(apiKeyApi, 'apiKeyStatistics').mockResolvedValue(stats);
    vi.spyOn(requestApi, 'requests').mockResolvedValue({
      requests: [{ id: 'r1', model: 'gpt-4o', created_at: '2026-11-18 10:00:00', status: 200, duration_ms: 120 }],
      next_cursor: null,
      page_size: 50,
    });
    renderPage();
    await waitFor(() => expect(screen.getAllByText('gpt-4o').length).toBe(1));
  });
