import { fireEvent, screen, waitFor, within } from '@testing-library/dom';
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
    request_count: 120, failed_requests: 4,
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

beforeEach(() => { vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test'); });
afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('api-keys create and row actions', () => {
  test('uses the metric labels and nine-column table without a card toggle', async () => {
    setup();
    await screen.findByRole('button', { name: 'alpha' });
    expect(screen.getByText('Total API keys')).toBeTruthy();
    expect(screen.getByText('Requests recorded')).toBeTruthy();
    expect(screen.getByText('Spend this month')).toBeTruthy();
    expect(screen.getByText('Unlimited budget')).toBeTruthy();
    expect(document.querySelectorAll('table thead th').length).toBe(9);
    expect(screen.getAllByText('RPM').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Card view' })).toBeNull();
  });

  test('opens a drawer create dialog with its fields', async () => {
    setup();
    await fireEvent.click(await screen.findByRole('button', { name: 'New API key' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.classList.contains('modal--drawer')).toBe(true);
    const fields = within(document.querySelector('dialog[open]') as HTMLElement);
    expect(fields.getByLabelText('Monthly budget')).toBeTruthy();
    expect(fields.getByLabelText('Expires at')).toBeTruthy();
    expect(fields.getByLabelText('Activate key now')).toBeTruthy();
    expect(fields.getByText('Allowed providers')).toBeTruthy();
    expect(fields.getByLabelText('Allowed models')).toBeTruthy();
  });

  test('shows the one-time secret in its own dialog after create', async () => {
    vi.spyOn(apiKeyApi, 'createApiKey').mockResolvedValue({ id: 'new', name: 'new-key', key: 'exo_live_test', warning: '', key_tests: [] } as never);
    setup();
    await fireEvent.click(await screen.findByRole('button', { name: 'New API key' }));
    const form = within(document.querySelector('dialog[open]') as HTMLElement);
    await fireEvent.input(form.getByLabelText('Key name'), { target: { value: 'new-key' } });
    await fireEvent.click(form.getByRole('button', { name: 'Create key' }));

    await waitFor(() => expect(document.querySelectorAll('dialog[open]').length).toBe(1));
    expect(screen.getByText('exo_live_test')).toBeTruthy();
    expect(document.querySelector('dialog code')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'I saved the key' })).toBeTruthy();
  });

  test('row actions expose details, edit and a more menu', async () => {
    setup();
    const row = (await screen.findByRole('button', { name: 'alpha' })).closest('tr') as HTMLElement;
    const more = row.querySelector('[aria-label="More actions for alpha"]') as HTMLButtonElement;
    expect(more).toBeTruthy();
    await fireEvent.click(more);
    expect(screen.getByRole('menuitem', { name: 'Disable key' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Regenerate key' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Copy prefix' })).toBeTruthy();
  });
});
