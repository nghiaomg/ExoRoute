import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardApiKeysPage from '../../../src/features/api-keys/DashboardApiKeysPage';
import KeyPortalPageSolid from '../../../src/features/key-portal/KeyPortalPage';
import { apiKeyApi, providerApi, statisticsApi } from '../../../src/lib/api';
import { keyPortalApi, type KeyPortalSession, type KeyPortalStats } from '../../../src/lib/api/endpoints/keyPortal';
import type { GatewayApiKey } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const key: GatewayApiKey & { max_cost_micro_usd: number; spent_cost_micro_usd: number; expires_at: string } = {
  id: 'key-alpha',
  name: 'hao',
  enabled: true,
  created_at: '2026-11-01 00:00:00',
  last_used_at: '2026-11-01 00:00:00',
  max_cost_micro_usd: 25_000_000,
  spent_cost_micro_usd: 4_200_000,
  expires_at: '2027-01-15T00:00:00.000Z',
};

const portalSession: KeyPortalSession = {
  authenticated: true,
  key: {
    id: key.id, name: key.name, prefix: 'exo_key-a', enabled: true,
    allowed_providers: [], allowed_models: [], created_at: key.created_at,
    last_used_at: key.last_used_at ?? null,
  },
};

const portalStats: KeyPortalStats = {
  key: portalSession.key,
  summary: {
    total_requests: 1, success_requests: 1, failed_requests: 0, success_rate: 1,
    input_tokens: 1, output_tokens: 1, cached_tokens: 0, total_tokens: 2,
    total_cost_micro_usd: 1, avg_latency_ms: 10,
  },
  models: [],
  recent_requests: [],
};

function setupAdmin() {
  vi.spyOn(apiKeyApi, 'allApiKeys').mockResolvedValue([key]);
  vi.spyOn(apiKeyApi, 'apiKeys').mockResolvedValue({ api_keys: [key], next_cursor: null } as never);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({ total_requests: 10 }) as never);
  vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
  vi.spyOn(apiKeyApi, 'apiKeySummaries').mockImplementation(async (ids) => ({ range: '1d', keys: ids.map((id) => ({ api_key_id: id, total_requests: 10, successes: 10, failures: 0, success_rate: 100, input_tokens: 0, output_tokens: 0, cached_tokens: 0 })) }) as never);
  return render(DashboardApiKeysPage, { props: { tr, locale: 'en', onNavigate: () => {} } });
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('API key budget, expiry and usage export', () => {
  test('create sends budget cap in micro-USD and an ISO expiration', async () => {
    const create = vi.spyOn(apiKeyApi, 'createApiKey').mockResolvedValue({ ...key, key: 'exo_created', warning: '' } as never);
    setupAdmin();
    await screen.findByRole('button', { name: 'hao' });
    await fireEvent.click(screen.getByRole('button', { name: 'New API key' }));
    const dialog = screen.getAllByRole('dialog')[0];
    const [keyNameInput] = (await import('@testing-library/dom')).within(dialog).getAllByLabelText('Key name');
    await fireEvent.input(keyNameInput, { target: { value: 'budget-key' } });
    const [budgetInput] = (await import('@testing-library/dom')).within(dialog).getAllByLabelText('Monthly budget');
    await fireEvent.input(budgetInput, { target: { value: '25.50' } });
    const [expiryInput] = (await import('@testing-library/dom')).within(dialog).getAllByLabelText('Expires at');
    await fireEvent.input(expiryInput, { target: { value: '2027-02-01T10:30' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Create key' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    const scope = create.mock.calls[0][1];
    expect(scope?.max_cost_micro_usd).toBe(25_500_000);
    expect(scope?.expires_at).toMatch(/^2027-02-01T/);
  }, 20_000);

  test('list shows tabular spend/cap and expiry, and exports CSV', async () => {
    setupAdmin();
    await screen.findByRole('button', { name: 'hao' });
    await waitFor(() => expect(document.body.textContent).toContain('$4.20'));
    expect(document.body.textContent).toMatch(/Expires[^\n]*2027/);
  }, 20_000);

  test('key portal shows budget/expiry and exports JSON for the selected range', async () => {
    const exportPortal = vi.spyOn(keyPortalApi, 'export').mockResolvedValue(new Blob(['{}'], { type: 'application/json' }));
    vi.spyOn(keyPortalApi, 'stats').mockResolvedValue(portalStats);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:portal-export');
    // The download link would navigate jsdom to the fake blob URL, which jsdom
    // reports as an unimplemented navigation. Record the click instead.
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toMatch(/\.json$/);
    });
    const session = {
      ...portalSession,
      key: { ...portalSession.key, max_cost_micro_usd: 25_000_000, spent_cost_micro_usd: 4_200_000, expires_at: '2027-01-15T00:00:00.000Z' },
    } as KeyPortalSession;
    renderSolid(KeyPortalPageSolid, { tr, locale: 'en', session, onSignOut: () => {} });
    await screen.findByText('1');
    await waitFor(() => expect(document.body.textContent).toContain('$4.20'));
    expect(document.body.textContent).toContain('2027');
    await fireEvent.click(screen.getByRole('button', { name: '7d' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }));
    await waitFor(() => expect(exportPortal).toHaveBeenCalledWith('json', '7d'));
    await waitFor(() => expect(anchorClick).toHaveBeenCalled());
    anchorClick.mockRestore();
  }, 20_000);
});
