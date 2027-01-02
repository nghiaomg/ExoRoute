import { screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardQuotaPageSolid from '../../../src/features/quota/DashboardQuotaPage';
import { providerApi, quotaApi } from '../../../src/lib/api';
import type { Provider, ProviderAdapterCapabilities } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const quotaCapabilities: ProviderAdapterCapabilities = {
  api_keys: true,
  oauth_accounts: false,
  model_discovery: true,
  usage_limits: true,
  api_key_usage: false,
  api_key_auth_assist: false,
  model_catalog_authoritative: true,
  event_stream_response: false,
  auth_panel: null,
};

function provider(id: string, apiKeyCount = 1): Provider {
  return {
    id,
    adapter_id: id,
    name: id,
    base_url: `https://${id}.example.com`,
    enabled: true,
    api_key_count: apiKeyCount,
    auth_type: 'bearer',
    preferred_protocol: 'chat_completions',
    supported_protocols: ['chat_completions'],
    capabilities: quotaCapabilities,
  };
}

function renderPage() {
  const container = renderSolid(DashboardQuotaPageSolid, { tr, locale: 'en', onConnectionChange: () => {} });
  (container.querySelector('#quota-tab-by-provider') as HTMLButtonElement).click();
  return container;
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('quota status truthfulness', () => {
  test('uses credits when quota amount has no unit', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([provider('provider-a')]);
    vi.spyOn(quotaApi, 'providerUsage').mockResolvedValue({
      accounts: [{
        key_id: 'key-a',
        name: 'Account A',
        status: 'fresh',
        snapshot: {
          limit_reached: false,
          quotas: [{ id: 'monthly', label: 'Monthly', used_percent: 0, remaining_percent: 100, used_amount: 1000, limit_amount: 1000 }],
        },
      }],
      next_cursor: null,
    });

    renderPage();

    await waitFor(() => expect(document.body.textContent).toContain('1,000'));
  });

  test('does not report healthy when no provider returns quota data', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([provider('provider-a')]);
    vi.spyOn(quotaApi, 'providerUsage').mockResolvedValue({ accounts: [], next_cursor: null });

    renderPage();

    await waitFor(() => expect(document.body.textContent).toContain('No quota data reported yet'));
    expect(document.querySelector('article[id^="quota-card-"]')).toBeTruthy();
    expect(screen.queryByText('All providers healthy')).toBeNull();
  });

  test('does not report healthy when a quota account is stale', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([provider('provider-a')]);
    vi.spyOn(quotaApi, 'providerUsage').mockResolvedValue({
      accounts: [{
        key_id: 'key-a',
        name: 'Account A',
        status: 'stale',
        snapshot: {
          limit_reached: false,
          quotas: [{ id: 'daily', label: 'Daily', used_percent: 20, remaining_percent: 80 }],
        },
      }],
      next_cursor: null,
    });

    renderPage();

    await waitFor(() => expect(document.body.textContent).toMatch(/Daily|Account A|stale/));
    await waitFor(() => expect(document.querySelector('article[id^="quota-card-"]')).toBeTruthy());
    expect(screen.queryByText('All providers healthy')).toBeNull();
  });
});
