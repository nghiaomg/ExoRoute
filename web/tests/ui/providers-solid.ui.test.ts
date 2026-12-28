import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardProvidersPageSolid from '../../src/features/providers/DashboardProvidersPageSolid';
import { providerApi, statisticsApi } from '../../src/lib/api';
import { dashboardToast, dismissDashboardToast } from '../../src/lib/dashboard-ui';
import type { Provider, ProviderPreset, Translate } from '../../src/lib/types';
import { statisticsFixture } from './support/statistics';
import { cleanupSolid, renderSolid } from './solid-test-utils';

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
const providers: Provider[] = [
  {
    id: 'alpha-main', adapter_id: 'alpha', name: 'Alpha Cloud', base_url: 'https://alpha.example.com/v1', enabled: true,
    auth_type: 'bearer', api_key_count: 2, invalid_api_key_count: 0, model_count: 4,
    preferred_protocol: 'chat_completions', supported_protocols: ['chat_completions'],
  },
  {
    id: 'alpha-backup', adapter_id: 'alpha', name: 'Backup Cloud', base_url: 'https://backup.example.com/v1', enabled: false,
    auth_type: 'bearer', api_key_count: 1, invalid_api_key_count: 0, model_count: 2,
    preferred_protocol: 'chat_completions', supported_protocols: ['chat_completions'],
  },
];

function setup(onNavigate: (page: string) => void = () => {}): void {
  vi.spyOn(providerApi, 'providers').mockResolvedValue(providers.map((provider) => ({ ...provider })));
  vi.spyOn(providerApi, 'providerPresets').mockResolvedValue([preset]);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({
    providers: { rows: [
      { provider: 'alpha-main', requests: 10, successes: 10, success_rate: 100, average_latency_ms: 220, input_tokens: 0, output_tokens: 0 },
      { provider: 'alpha-backup', requests: 90, successes: 81, success_rate: 90, average_latency_ms: 440, input_tokens: 0, output_tokens: 0 },
    ], truncated: false },
  }));
  renderSolid(DashboardProvidersPageSolid, {
    tr, locale: 'en', onConnectionChange: () => {}, onProviderCountChange: () => {}, onNavigate,
  });
}

afterEach(() => { cleanupSolid(); dismissDashboardToast(); dashboardToast.set(null); vi.restoreAllMocks(); });

describe('Solid providers route', () => {
  test('renders provider metrics, filters by status and switches to table view', async () => {
    setup();
    await screen.findAllByText('Alpha Cloud');
    expect(screen.getAllByText('Backup Cloud').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('dl.grid > div')).toHaveLength(4);
    fireEvent.input(screen.getByPlaceholderText('Search providers...'), { target: { value: 'Backup' } });
    await waitFor(() => expect(screen.queryAllByText('Alpha Cloud')).toHaveLength(0));
    expect(screen.getAllByText('Backup Cloud').length).toBeGreaterThan(0);
    fireEvent.input(screen.getByPlaceholderText('Search providers...'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'disabled' } });
    await waitFor(() => expect(screen.queryAllByText('Alpha Cloud')).toHaveLength(0));
    expect(screen.getAllByText('Backup Cloud').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'all' } });
    fireEvent.click(screen.getByRole('button', { name: 'Table view' }));
    expect(document.querySelectorAll('thead th')).toHaveLength(8);
    expect(document.querySelectorAll('tbody tr')).toHaveLength(2);
  });

  test('tests only enabled providers and displays each result', async () => {
    const testModels = vi.spyOn(providerApi, 'providerModels').mockResolvedValue({ models: ['gpt-4o'], has_more: false });
    setup();
    await screen.findAllByText('Alpha Cloud');
    fireEvent.click(screen.getByRole('button', { name: 'Test all' }));
    const dialog = await screen.findByRole('dialog', { name: 'Connection test' });
    expect(await within(dialog).findByText('available · 1 models')).toBeTruthy();
    expect(testModels).toHaveBeenCalledTimes(1);
    expect(testModels).toHaveBeenCalledWith('alpha-main', { limit: 1 });
    expect(within(dialog).queryByText('Backup Cloud')).toBeNull();
  });

  test('pauses an enabled provider using the update API', async () => {
    const update = vi.spyOn(providerApi, 'updateProvider').mockResolvedValue({ ok: true });
    setup();
    await screen.findAllByText('Alpha Cloud');
    const card = document.querySelector('article') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('alpha-main', { enabled: false }));
    expect(within(card).getByRole('button', { name: 'Enable' })).toBeTruthy();
  });

  test('opens provider details from a table row with Enter', async () => {
    const onNavigate = vi.fn();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    setup(onNavigate);
    await screen.findAllByText('Alpha Cloud');
    fireEvent.click(screen.getByRole('button', { name: 'Table view' }));
    const row = document.querySelector('tbody tr[data-clickable="true"]') as HTMLElement;
    fireEvent.keyDown(row, { key: 'Enter' });
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('provider-detail:alpha-main'));
  });

  test('allows closing the connection-test drawer while a request is still running', async () => {
    let finishTest: ((value: { models: string[]; has_more: boolean }) => void) | undefined;
    vi.spyOn(providerApi, 'providerModels').mockImplementation(() => new Promise((resolve) => { finishTest = resolve; }));
    setup();
    await screen.findAllByText('Alpha Cloud');
    fireEvent.click(screen.getByRole('button', { name: 'Test all' }));
    const dialog = await screen.findByRole('dialog', { name: 'Connection test' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Connection test' })).toBeNull());
    finishTest?.({ models: [], has_more: false });
  });
});
