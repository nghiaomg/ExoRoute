import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardQuotaPageSolid from '../../../src/features/quota/DashboardQuotaPage';
import { providerApi, quotaApi } from '../../../src/lib/api';
import type { Provider, ProviderAdapterCapabilities, ProviderQuotaOverviewRow } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const capabilities: ProviderAdapterCapabilities = {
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

function provider(id: string): Provider {
  return {
    id,
    adapter_id: id,
    name: id,
    base_url: `https://${id}.example.com`,
    enabled: true,
    api_key_count: 1,
    auth_type: 'bearer',
    preferred_protocol: 'chat_completions',
    supported_protocols: ['chat_completions'],
    capabilities,
  };
}

const unknownRow: ProviderQuotaOverviewRow = {
  provider_id: 'provider-a',
  name: 'provider-a',
  adapter_id: 'provider-a',
  status: 'unknown',
  known_keys: 0,
  limit_reached_keys: 0,
  best_headroom_percent: null,
  next_reset_at: null,
  fetched_at_ms: null,
} as ProviderQuotaOverviewRow;

function renderAcrossTab() {
  return renderSolid(DashboardQuotaPageSolid, { tr, locale: 'en', onConnectionChange: () => {} });
}

function renderByProviderTab() {
  const container = renderAcrossTab();
  (container.querySelector('#quota-tab-by-provider') as HTMLButtonElement).click();
  return container;
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('quota overview', () => {
  test('overview explains a provider without a reading and shows no invented zero for keys at limit', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([provider('provider-a')]);
    vi.spyOn(quotaApi, 'providerQuotaOverview').mockResolvedValue({ providers: [unknownRow], next_cursor: null });
    vi.spyOn(quotaApi, 'providerUsage').mockResolvedValue({ accounts: [], next_cursor: null });

    renderAcrossTab();

    await waitFor(() => expect(document.body.textContent).toContain('No reading yet. Refresh retries the check. If it stays empty, verify the provider keys and connection.'));
    const row = screen.getByText('provider-a', { selector: 'td' }).closest('tr') as HTMLElement;
    const cells = Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim());
    expect(cells[2]).toBe('—');
    expect(cells[4]).toBe('—');
  });

  test('overview retry reloads the quota overview after a failed load', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    const overview = vi.spyOn(quotaApi, 'providerQuotaOverview')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ providers: [unknownRow], next_cursor: null });

    renderAcrossTab();

    await waitFor(() => expect(document.body.textContent).toContain('Could not load provider quotas.'));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(overview).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(document.body.textContent).toContain('provider-a'));
  });

  test('a provider whose usage request fails shows the error on its card with a retry action', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([provider('provider-a')]);
    vi.spyOn(quotaApi, 'providerUsage').mockRejectedValue(new Error('upstream 503'));

    renderByProviderTab();

    await waitFor(() => expect(document.body.textContent).toContain('Could not load usage for this provider.'));
    expect(document.body.textContent).toContain('upstream 503');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  test('refresh reloads the overview after refreshing each provider', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([provider('provider-a')]);
    const usage = vi.spyOn(quotaApi, 'providerUsage').mockResolvedValue({ accounts: [], next_cursor: null });
    const refresh = vi.spyOn(quotaApi, 'refreshProviderUsage').mockRejectedValue(new Error('upstream down'));
    const overview = vi.spyOn(quotaApi, 'providerQuotaOverview').mockResolvedValue({ providers: [unknownRow], next_cursor: null });

    renderAcrossTab();
    await waitFor(() => expect(overview).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(usage).toHaveBeenCalled());
    const refreshButton = screen.getByRole('button', { name: 'Refresh' }) as HTMLButtonElement;
    await waitFor(() => expect(refreshButton.disabled).toBe(false));

    fireEvent.click(refreshButton);

    await waitFor(() => expect(refresh).toHaveBeenCalledWith('provider-a'));
    await waitFor(() => expect(overview).toHaveBeenCalledTimes(2));
  });

  test('tabs move with arrow keys and each tab controls its own panel', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(quotaApi, 'providerQuotaOverview').mockResolvedValue({ providers: [], next_cursor: null });

    const container = renderAcrossTab();
    const across = container.querySelector('#quota-tab-across') as HTMLButtonElement;
    const byProvider = container.querySelector('#quota-tab-by-provider') as HTMLButtonElement;
    expect(across.getAttribute('aria-controls')).toBe('quota-panel-across');
    expect(byProvider.getAttribute('aria-controls')).toBe('quota-panel-by-provider');
    expect(across.getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(across.parentElement as HTMLElement, { key: 'ArrowRight' });

    await waitFor(() => expect(byProvider.getAttribute('aria-selected')).toBe('true'));
    expect(document.activeElement).toBe(byProvider);
    expect(byProvider.tabIndex).toBe(0);
    expect(across.tabIndex).toBe(-1);
  });
});
