import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import DashboardApiKeysPage from '../../../src/features/api-keys/DashboardApiKeysPage';
import { apiKeyApi, providerApi, statisticsApi } from '../../../src/lib/api';
import type { GatewayApiKey } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const keys: GatewayApiKey[] = [
  {
    id: 'key-alpha', name: 'alpha', enabled: true, created_at: '2026-11-01 00:00:00',
    last_used_at: '2026-11-16 19:42:18', max_cost_micro_usd: 10_000_000, spent_cost_micro_usd: 8_500_000,
    allowed_provider_ids: ['openai'], allowed_models: ['gpt-5'], expires_at: '2099-01-01 00:00:00',
    request_count: 120, failed_requests: 4, rpm: 60,
  },
  {
    id: 'key-bravo', name: 'bravo', enabled: false, created_at: '2026-10-01 00:00:00',
    last_used_at: null, expires_at: '2020-01-01 00:00:00',
  },
];

function setup() {
  vi.spyOn(apiKeyApi, 'apiKeys').mockResolvedValue({ api_keys: keys, next_cursor: null } as never);
  vi.spyOn(apiKeyApi, 'allApiKeys').mockResolvedValue(keys);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({ total_requests: 120 }) as never);
  vi.spyOn(providerApi, 'providers').mockResolvedValue([{ id: 'openai', name: 'OpenAI' }] as never);
  vi.spyOn(apiKeyApi, 'apiKeySummaries').mockImplementation(async (ids) => ({
    range: '1d',
    keys: ids.map((id) => ({ api_key_id: id, total_requests: 120, successes: 116, failures: 4, success_rate: 96.7, input_tokens: 0, output_tokens: 0, cached_tokens: 0 })),
  }) as never);
  return render(DashboardApiKeysPage, { props: { tr, locale: 'en', onNavigate: vi.fn() } });
}

beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
});

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('api keys list', () => {
  test('renders metrics and the nine-column table', async () => {
    setup();
    await screen.findByRole('button', { name: 'alpha' });
    expect(document.querySelectorAll('dl > div').length).toBe(4);
    expect(document.querySelectorAll('table thead th').length).toBe(9);
    expect(document.querySelector('table tbody i')).not.toBeNull();
    expect(screen.getAllByText('60').length).toBeGreaterThan(0);
  });

  test('shows scope chips, budget progress and status badges', async () => {
    setup();
    await screen.findByRole('button', { name: 'alpha' });
    expect(screen.getAllByText('1 Providers').length).toBeGreaterThan(0);
    expect(screen.getAllByText('1 models').length).toBeGreaterThan(0);
    expect(screen.getAllByText('85%').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Expired').length).toBeGreaterThan(0);
  });

  test('search and status filter can be cleared', async () => {
    setup();
    await screen.findByRole('button', { name: 'alpha' });
    await fireEvent.input(screen.getByPlaceholderText('Search keys…'), { target: { value: 'bravo' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'alpha' })).toBeNull());
    const clear = await screen.findByRole('button', { name: 'Clear filters' });
    await fireEvent.click(clear);
    expect(await screen.findByRole('button', { name: 'alpha' })).toBeTruthy();
  });
});
