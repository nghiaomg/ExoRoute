import { fireEvent, render, screen, waitFor } from '../support/ui-testing-library';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ProviderDetailRoutePage from '../../../src/features/providers/detail/ProviderDetailRoutePage';
import { providerApi, statisticsApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import type { Provider, ProviderKey, ProviderPreset } from '../../../src/lib/types';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const provider: Provider = {
  id: 'openai', adapter_id: 'openai', name: 'OpenAI', base_url: 'https://api.openai.com/v1',
  enabled: true, auth_type: 'bearer', preferred_protocol: 'chat_completions',
  supported_protocols: ['chat_completions'], model_prefix: 'openai', api_key_count: 2,
  invalid_api_key_count: 0, model_count: 4,
};
const preset: ProviderPreset = {
  id: 'openai', adapter_id: 'openai', name: 'OpenAI', description: '', category: 'cloud_api', labels: [],
  default_base_url: 'https://api.openai.com/v1', default_logo_url: null, default_model_prefix: 'openai',
  default_auth_type: 'bearer', supported_auth_types: ['bearer'], default_preferred_protocol: 'chat_completions',
  default_supported_protocols: ['chat_completions'], protocol_selectable: true,
  capabilities: { api_keys: true, oauth_accounts: false, model_discovery: true, usage_limits: false, api_key_usage: false, response_stream: 'unsupported', local_dynamic_model_discovery: false, model_catalog_authoritative: false, event_stream_response: false, auth_panel: null },
};

function setup(current = provider) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.spyOn(providerApi, 'providers').mockResolvedValue([current]);
  vi.spyOn(providerApi, 'providerPresets').mockResolvedValue([preset]);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue({
    providers: { rows: [{ provider: 'openai', requests: 1200, successes: 1188, success_rate: 99, average_latency_ms: 320, input_tokens: 1000, output_tokens: 200 }], truncated: false },
  } as never);
  return render(ProviderDetailRoutePage, { props: { tr, locale: 'en', page: `provider-detail:${current.id}`, onNavigate: vi.fn() } });
}

afterEach(() => vi.restoreAllMocks());

describe('provider detail', () => {
  test('renders header, metrics and four tabs', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'OpenAI' })).toBeTruthy();
    expect(document.querySelectorAll('dl > div').length).toBeGreaterThanOrEqual(4);
    expect(document.querySelectorAll('[role="tab"]').length).toBe(4);
    expect(screen.getByText(/curl \S+\/v1\/chat\/completions/)).toBeTruthy();
    expect(screen.queryByText(/curl https:\/\/api\.openai\.com/)).toBeNull();
  });

  test('switches detail tabs', async () => {
    setup();
    await screen.findByRole('heading', { name: 'OpenAI' });
    await fireEvent.click(screen.getByRole('tab', { name: 'API keys' }));
    expect(screen.getByRole('button', { name: 'Add API key' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Account' })).toBeNull();
    await fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByRole('button', { name: 'Provider settings' })).toBeTruthy();
  });
});

function oauthProvider(id: string, panel: string, apiKeys = false): Provider {
  return {
    ...provider, id, adapter_id: id, name: id, api_key_count: 0,
    capabilities: { ...preset.capabilities, oauth_accounts: true, api_keys: apiKeys, auth_panel: panel },
  };
}

const account: ProviderKey = {
  id: 'account-1', name: 'Work account', enabled: true, invalid: false,
  credential_type: 'oauth', created_at: '2026-12-21 10:00:00',
};

describe('provider OAuth accounts', () => {
  test('OAuth-only providers offer Account and their callback sign-in', async () => {
    const list = vi.spyOn(providerApi, 'providerKeys').mockResolvedValue({ keys: [account] });
    const create = vi.spyOn(providerApi, 'createProviderKey');
    vi.spyOn(window, 'open').mockReturnValue(null);
    const start = vi.spyOn(providerApi, 'startProviderAuth').mockResolvedValue({
      flow_id: 'flow-callback', authorization_url: 'https://auth.example.test/authorize',
      method: 'authorization_code',
    });
    setup(oauthProvider('openai-codex', 'openai_codex'));
    await fireEvent.click(await screen.findByRole('button', { name: 'Manage accounts' }));
    expect(screen.getByRole('tab', { name: 'Account' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('tab', { name: 'API keys' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add API key' })).toBeNull();
    expect(await screen.findByText('Work account')).toBeTruthy();
    expect(list).toHaveBeenCalledWith('openai-codex', undefined, 50, 'oauth');
    await fireEvent.click(screen.getByRole('button', { name: 'Connect account' }));
    expect(start).toHaveBeenCalledWith('openai-codex');
    expect(create).not.toHaveBeenCalled();
  });

  test('device approval refreshes the Account list without posting an API key', async () => {
    const list = vi.spyOn(providerApi, 'providerKeys').mockResolvedValueOnce({ keys: [] })
      .mockResolvedValue({ keys: [account] });
    vi.spyOn(window, 'open').mockReturnValue(null);
    const start = vi.spyOn(providerApi, 'startProviderAuth').mockResolvedValue({
      flow_id: 'flow-device', authorization_url: 'https://auth.example.test/device',
      method: 'device_code', user_code: 'TEST-CODE', interval: 1,
    });
    const poll = vi.spyOn(providerApi, 'pollProviderAuth').mockResolvedValue({ status: 'connected' });
    setup(oauthProvider('kilocode', 'kilocode'));
    await fireEvent.click(await screen.findByRole('tab', { name: 'Account' }));
    expect(await screen.findByText('No kilocode accounts connected yet.')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Connect account' }));
    expect(await screen.findByText('TEST-CODE')).toBeTruthy();
    expect(await screen.findByText('Work account', {}, { timeout: 5000 })).toBeTruthy();
    expect(start).toHaveBeenCalledWith('kilocode');
    expect(poll).toHaveBeenCalledWith('kilocode', 'flow-device');
    expect(list.mock.calls.every((call) => call[3] === 'oauth')).toBe(true);
  });

  test('hybrid providers keep a separate API key view and manage account credentials by ID', async () => {
    const list = vi.spyOn(providerApi, 'providerKeys').mockImplementation(async (_id, _cursor, _limit, type) => ({
      keys: type === 'oauth' ? [account] : [{ ...account, id: 'manual-1', name: 'Manual key', credential_type: 'api_key' }],
    }));
    const update = vi.spyOn(providerApi, 'updateProviderKey').mockResolvedValue({
      ok: true, id: account.id, name: account.name, enabled: false,
    });
    setup(oauthProvider('cline', 'cline', true));
    await fireEvent.click(await screen.findByRole('tab', { name: 'Account' }));
    expect(await screen.findByText('Work account')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Disable account “Work account”' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('cline', account.id, { enabled: false }));
    await fireEvent.click(screen.getByRole('tab', { name: 'API keys' }));
    expect(await screen.findByText('Manual key')).toBeTruthy();
    expect(screen.queryByText('Work account')).toBeNull();
    expect(list).toHaveBeenCalledWith('cline', undefined, 50, 'api_key');
    expect(screen.getByRole('button', { name: 'Add API key' })).toBeTruthy();
  });
});
