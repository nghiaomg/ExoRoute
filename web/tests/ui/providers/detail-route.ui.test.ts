import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import ProviderDetailRoutePageSolid from '../../../src/features/providers/detail/ProviderDetailRoutePage';
import { comboApi, providerApi, statisticsApi } from '../../../src/lib/api';
import type { Provider, ProviderKey } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const provider: Provider = {
  id: 'openai', adapter_id: 'openai', name: 'OpenAI', base_url: 'https://api.openai.com/v1', enabled: true,
  auth_type: 'bearer', preferred_protocol: 'chat_completions', supported_protocols: ['chat_completions'],
  model_prefix: 'openai', api_key_count: 2, invalid_api_key_count: 0, model_count: 4,
  capabilities: { api_keys: true, oauth_accounts: false, model_discovery: true, usage_limits: false, api_key_usage: false, api_key_auth_assist: false, model_catalog_authoritative: false, event_stream_response: false, auth_panel: null },
};
const commandCodeProvider: Provider = {
  ...provider,
  id: 'command-code-provider',
  adapter_id: 'command_code',
  name: 'Command Code',
  capabilities: { ...provider.capabilities!, api_key_auth_assist: true, auth_panel: 'command_code' },
};

function setup(current = provider, keyRows: ProviderKey[] = []) {
  vi.spyOn(providerApi, 'providers').mockResolvedValue([current]);
  vi.spyOn(providerApi, 'providerKeys').mockResolvedValue({ keys: keyRows, next_cursor: null });
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({
    providers: { rows: [{ provider: 'openai', requests: 1200, successes: 1188, success_rate: 99, average_latency_ms: 320, input_tokens: 1000, output_tokens: 200 }], truncated: false },
  }));
  vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
  return renderSolid(ProviderDetailRoutePageSolid, { tr, locale: 'en', page: `provider-detail:${current.id}`, onNavigate: vi.fn() });
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });
beforeEach(() => vi.spyOn(window, 'scrollTo').mockImplementation(() => {}));

describe('provider details route', () => {
  test('loads provider telemetry and renders the four detail tabs', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'OpenAI' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Health (24h)' })).toBeTruthy();
    expect(screen.getAllByText('1,200').length).toBeGreaterThanOrEqual(2);
    expect(document.querySelectorAll('[role="tab"]')).toHaveLength(4);
    expect(screen.getByRole('img', { name: /Latency covers the full upstream response/ })).toBeTruthy();
    expect(screen.getByText(/curl \S+\/v1\/chat\/completions/)).toBeTruthy();
  });

  test('switches detail tabs and opens the Solid key manager', async () => {
    setup();
    await screen.findByRole('heading', { name: 'OpenAI' });
    fireEvent.click(screen.getByRole('tab', { name: 'API keys' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add API key' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Add API key' }));
    expect(await screen.findByRole('dialog', { name: 'API keys' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByRole('button', { name: 'Provider settings' })).toBeTruthy();
  });

  test('shows Command Code Studio sign-in above the provider key list', async () => {
    setup(commandCodeProvider);
    await screen.findByRole('heading', { name: 'Command Code' });
    fireEvent.click(screen.getByRole('tab', { name: 'API keys' }));
    expect(await screen.findByRole('heading', { name: 'Command Code Studio' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect with Command Code Studio' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add API key' })).toBeTruthy();
  });

  test('shows a recoverable missing provider state', async () => {
    const onNavigate = vi.fn();
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture());
    vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
    renderSolid(ProviderDetailRoutePageSolid, { tr, locale: 'en', page: 'provider-detail:missing', onNavigate });
    expect(await screen.findByText('Provider not found')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to providers' }));
    expect(onNavigate).toHaveBeenCalledWith('providers');
  });

  test('renames and confirms removal of an API key from the Solid credential list', async () => {
    const key: ProviderKey = { id: 'key-1', name: 'Primary key', credential_type: 'api_key', enabled: true, invalid: false, created_at: '2026-01-01T00:00:00Z' };
    const update = vi.spyOn(providerApi, 'updateProviderKey').mockResolvedValue({ ok: true, id: key.id, name: 'Renamed key', enabled: true });
    const remove = vi.spyOn(providerApi, 'deleteProviderKey').mockResolvedValue(undefined);
    setup(provider, [key]);
    await screen.findByRole('heading', { name: 'OpenAI' });
    fireEvent.click(screen.getByRole('tab', { name: 'API keys' }));
    expect(await screen.findByText('Primary key')).toBeTruthy();
    vi.mocked(providerApi.providerKeys).mockResolvedValueOnce({ keys: [{ ...key, name: 'Renamed key' }], next_cursor: null });
    fireEvent.click(screen.getByRole('button', { name: 'Rename key “Primary key”' }));
    fireEvent.input(screen.getByRole('textbox', { name: 'Key name' }), { target: { value: 'Renamed key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key name' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('openai', 'key-1', { name: 'Renamed key' }));
    expect(await screen.findByText('Renamed key')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove provider key “Renamed key”' }));
    expect(await screen.findByRole('alertdialog', { name: 'Are you absolutely sure?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove key' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('openai', 'key-1'));
  });
});
