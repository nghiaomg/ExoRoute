import { fireEvent, render, screen, waitFor, within } from './ui-testing-library';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import DashboardProvidersPage from '../../src/features/providers/DashboardProvidersPage';
import { providerApi, statisticsApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';
import type { Provider, ProviderPreset } from '../../src/lib/types';
import { statisticsFixture } from './support/statistics';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const capabilities = {
  api_keys: true, oauth_accounts: false, local_usage_meter: false, local_quota_tracking: false,
  model_discovery: true, usage_limits: false, api_key_usage: false, provider_key_test_mode: 'unsupported' as const,
  local_dynamic_model_discovery: false, model_catalog_authoritative: false, event_stream_response: false, auth_panel: null,
};

const preset: ProviderPreset = {
  id: 'alpha', adapter_id: 'alpha', name: 'Alpha Cloud', description: '', category: 'cloud_api', labels: [],
  default_base_url: 'https://alpha.example.com/v1', default_logo_url: null, default_model_prefix: 'alpha',
  default_auth_type: 'bearer', supported_auth_types: ['bearer'], default_preferred_protocol: 'chat_completions',
  default_supported_protocols: ['chat_completions'], protocol_selectable: true, capabilities,
};

function provider(id: string, name: string, enabled: boolean, modelCount: number, logoUrl?: string): Provider {
  return {
    id, adapter_id: 'alpha', name, base_url: 'https://alpha.example.com/v1', enabled,
    auth_type: 'bearer', api_key_count: 2, invalid_api_key_count: 0, model_count: modelCount,
    logo_url: logoUrl,
    preferred_protocol: 'chat_completions', supported_protocols: ['chat_completions'],
  };
}

function renderPage(): void {
  render(DashboardProvidersPage, { props: { tr, locale: 'en', onConnectionChange: () => {}, onProviderCountChange: () => {} } });
}

beforeEach(() => {
  vi.spyOn(providerApi, 'providers').mockResolvedValue([provider('alpha', 'Alpha Cloud', true, 4), provider('beta', 'Beta Gateway', false, 2)]);
  vi.spyOn(providerApi, 'providerPresets').mockResolvedValue([preset]);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({
    providers: {
      rows: [
        { provider: 'alpha', requests: 10, successes: 10, success_rate: 100, average_latency_ms: 220, input_tokens: 0, output_tokens: 0 },
        { provider: 'beta', requests: 90, successes: 81, success_rate: 90, average_latency_ms: 440, input_tokens: 0, output_tokens: 0 },
      ],
      truncated: false,
    },
  }));
});

afterEach(() => vi.restoreAllMocks());

describe('v2 providers list', () => {
  test('renders sketch-style metrics, filters and cards', async () => {
    renderPage();
    await waitFor(() => expect([...document.querySelectorAll('article')].some((card) => card.textContent?.includes('Alpha Cloud'))).toBe(true));
    expect(document.querySelectorAll('article').length).toBe(2);
    expect(document.querySelectorAll('dl')[0]?.querySelectorAll(':scope > div').length).toBe(4);
    expect(screen.getByPlaceholderText('Search providers...')).toBeTruthy();
  });

  test('switches to the eight-column table view', async () => {
    renderPage();
    await waitFor(() => expect([...document.querySelectorAll('article')].some((card) => card.textContent?.includes('Alpha Cloud'))).toBe(true));
    await fireEvent.click(screen.getByRole('button', { name: 'Table view' }));
    expect(document.querySelectorAll('article').length).toBe(0);
    expect(document.querySelectorAll('table thead th').length).toBe(8);
  });

  test('renders provider logo images in cards and table rows', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([
      provider('inferx', 'inferX', true, 1, 'https://cdn.example.com/inferx.png'),
    ]);
    renderPage();
    await waitFor(() => expect([...document.querySelectorAll('article')].some((item) => item.textContent?.includes('inferX'))).toBe(true));
    const card = [...document.querySelectorAll('article')].find((item) => item.textContent?.includes('inferX'));
    expect(card?.querySelector('img')?.getAttribute('src'))
      .toBe('https://cdn.example.com/inferx.png');

    await fireEvent.click(screen.getByRole('button', { name: 'Table view' }));
    const row = document.querySelector('table tbody tr');
    expect(row?.querySelector('img')?.getAttribute('src'))
      .toBe('https://cdn.example.com/inferx.png');
  });

  test('filters by search text and status', async () => {
    renderPage();
    await waitFor(() => expect([...document.querySelectorAll('article')].some((card) => card.textContent?.includes('Alpha Cloud'))).toBe(true));
    await fireEvent.input(screen.getByPlaceholderText('Search providers...'), { target: { value: 'Beta' } });
    await waitFor(() => expect([...document.querySelectorAll('article')].some((card) => card.textContent?.includes('Alpha Cloud'))).toBe(false));
    expect([...document.querySelectorAll('article')].some((card) => card.textContent?.includes('Beta Gateway'))).toBe(true);
    await fireEvent.input(screen.getByPlaceholderText('Search providers...'), { target: { value: '' } });
    await fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'disabled' } });
    await waitFor(() => expect([...document.querySelectorAll('article')].some((card) => card.textContent?.includes('Alpha Cloud'))).toBe(false));
    expect([...document.querySelectorAll('article')].some((card) => card.textContent?.includes('Beta Gateway'))).toBe(true);
  });

  test('reuses a configured provider and only offers deletion for custom providers', async () => {
    vi.mocked(providerApi.providers).mockResolvedValue([
      provider('alpha', 'Alpha Cloud', true, 4),
      { ...provider('custom', 'My custom provider', false, 0), adapter_id: 'generic' },
    ]);
    vi.mocked(providerApi.providerPresets).mockResolvedValue([
      preset, { ...preset, id: 'custom', adapter_id: 'generic', category: 'custom' },
    ]);
    const create = vi.spyOn(providerApi, 'createProvider');
    const onNavigate = vi.fn();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(DashboardProvidersPage, { props: { tr, locale: 'en', onConnectionChange: () => {}, onProviderCountChange: () => {}, onNavigate } });
    await waitFor(() => expect([...document.querySelectorAll('article')].some((card) => card.textContent?.includes('Alpha Cloud'))).toBe(true));
    for (const selector of ['article', 'table tbody tr']) {
      if (selector.startsWith('table')) await fireEvent.click(screen.getByRole('button', { name: 'Table view' }));
      const rows = [...document.querySelectorAll<HTMLElement>(selector)];
      const builtin = within(rows.find((row) => row.textContent?.includes('Alpha Cloud'))!);
      const custom = within(rows.find((row) => row.textContent?.includes('My custom provider'))!);
      expect(builtin.getByRole('button', { name: 'Test' })).toBeTruthy();
      expect(builtin.getByRole('button', { name: 'Pause' })).toBeTruthy();
      expect(builtin.queryByRole('button', { name: 'Delete' })).toBeNull();
      expect(custom.getByRole('button', { name: 'Enable' })).toBeTruthy();
      expect(custom.getByRole('button', { name: 'Delete' })).toBeTruthy();
      await fireEvent.click(builtin.getByRole('button', { name: 'Details' }));
    }
    expect(onNavigate).toHaveBeenCalledWith('provider-detail:alpha');
    expect(create).not.toHaveBeenCalled();
  });

  test('sorts providers by request volume', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('article').length).toBe(2));
    await fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'requests' } });
    await waitFor(() => {
      const cards = [...document.querySelectorAll('article')].map((node) => node.querySelector('h3')?.textContent?.trim());
      expect(cards[0]).toBe('Beta Gateway');
    });
  });

  test('opens a preset directly in details without a create form', async () => {
    vi.spyOn(providerApi, 'providerPresets').mockResolvedValue([preset]);
    let created = false;
    const create = vi.spyOn(providerApi, 'createProvider').mockImplementation(async () => {
      created = true;
      return { id: 'new-provider', adapter_id: 'alpha', name: 'Alpha Cloud' };
    });
    vi.spyOn(providerApi, 'providers').mockImplementation(async () =>
      created ? [provider('new-provider', 'Alpha Cloud', true, 0)] : [],
    );
    const onNavigate = vi.fn();

    render(DashboardProvidersPage, { props: { tr, locale: 'en', onConnectionChange: () => {}, onProviderCountChange: () => {}, onNavigate } });
    await waitFor(() => expect(document.querySelectorAll('article').length).toBe(1));
    await fireEvent.click(document.querySelector('article button[aria-label="Details"]') as HTMLButtonElement);

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('provider-detail:new-provider'));
    expect(document.querySelector('.modal[open]')).toBeNull();
  });
});
