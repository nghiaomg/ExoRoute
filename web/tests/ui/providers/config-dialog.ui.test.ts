import { chooseOption } from '../support/select-helpers';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ProviderConfigDialogSolid from '../../../src/features/providers/dialogs/ProviderConfigDialog';
import { providerApi } from '../../../src/lib/api';
import { proxyApi } from '../../../src/lib/api/endpoints/proxies';
import type { Translate } from '../../../src/lib/format';
import type { Provider } from '../../../src/lib/types';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const provider: Provider = {
  id: 'openai-main', adapter_id: 'openai', name: 'OpenAI', base_url: 'https://api.openai.com/v1', enabled: true,
  auth_type: 'bearer', preferred_protocol: 'chat_completions', supported_protocols: ['chat_completions', 'responses'],
  model_prefix: 'openai', capabilities: { oauth_accounts: false },
};
const proxyOptions = [{ id: 'proxy-primary', name: 'Primary egress', enabled: true }, { id: 'proxy-backup', name: 'Backup egress', enabled: false }];

function setup(current = provider) {
  if (!vi.isMockFunction(proxyApi.proxyOptions)) vi.spyOn(proxyApi, 'proxyOptions');
  vi.mocked(proxyApi.proxyOptions).mockResolvedValue({ proxies: proxyOptions, next_cursor: null });
  const onClose = vi.fn();
  const onProviderUpdated = vi.fn();
  renderSolid(ProviderConfigDialogSolid, { getOpen: () => true, getProvider: () => current, tr, onClose, onProviderUpdated });
  return { onClose, onProviderUpdated };
}

afterEach(() => {
  cleanupSolid();
  vi.restoreAllMocks();
});

describe('provider settings dialog', () => {
  test('updates provider, thinking, key rotation, proxy and custom headers', async () => {
    const updateProvider = vi.spyOn(providerApi, 'updateProvider').mockResolvedValue({ ok: true, key_tests: [] });
    const updateThinking = vi.spyOn(providerApi, 'updateProviderThinkingSettings').mockResolvedValue({ ok: true });
    const updateStrategy = vi.spyOn(providerApi, 'updateProviderKeyStrategy').mockResolvedValue({ ok: true, strategy: 'round_robin' });
    const { onProviderUpdated } = setup();
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Base URL' }) as HTMLInputElement).value).toBe(provider.base_url));

    fireEvent.input(screen.getByRole('textbox', { name: 'Base URL' }), { target: { value: 'https://custom.example/v1///' } });
    fireEvent.input(screen.getByRole('textbox', { name: 'Model prefix' }), { target: { value: 'custom' } });
    fireEvent.input(screen.getByRole('textbox', { name: 'Logo image URL' }), { target: { value: 'https://assets.example/logo.svg' } });
    chooseOption(screen.getByRole('combobox', { name: 'Thinking block handling' }), 'Override with custom text');
    fireEvent.input(screen.getByRole('textbox', { name: 'Replacement text' }), { target: { value: 'Use concise reasoning.' } });
    chooseOption(screen.getByRole('combobox', { name: 'Key rotation strategy' }), 'Round robin');

    const proxySelect = screen.getByRole('combobox', { name: 'Egress proxy' });
    fireEvent.click(proxySelect);
    fireEvent.input(proxySelect, { target: { value: 'primary' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Primary egress' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add header' }));
    fireEvent.input(screen.getByRole('textbox', { name: 'Header name' }), { target: { value: 'x-client-region' } });
    fireEvent.input(screen.getByRole('textbox', { name: 'Header value' }), { target: { value: 'us-west' } });
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => expect(updateProvider).toHaveBeenCalledTimes(1));
    expect(updateProvider).toHaveBeenCalledWith('openai-main', expect.objectContaining({
      base_url: 'https://custom.example/v1', model_prefix: 'custom', logo_url: 'https://assets.example/logo.svg',
      proxy_id: 'proxy-primary', custom_headers: [{ name: 'x-client-region', value: 'us-west' }],
    }));
    await waitFor(() => expect(updateThinking).toHaveBeenCalledWith('openai-main', { mode: 'override', override_text: 'Use concise reasoning.' }));
    await waitFor(() => expect(updateStrategy).toHaveBeenCalledWith('openai-main', { strategy: 'round_robin' }));
    expect(onProviderUpdated).toHaveBeenCalledWith(expect.objectContaining({ base_url: 'https://custom.example/v1', proxy_id: 'proxy-primary', key_strategy: 'round_robin' }));
    expect((await screen.findByRole('status')).textContent).toContain('Provider configurations saved.');
  });

  test('preserves saved header values when leaving their value fields blank', async () => {
    const updateProvider = vi.spyOn(providerApi, 'updateProvider').mockResolvedValue({ ok: true, key_tests: [] });
    setup({ ...provider, custom_headers: ['x-existing-secret'] });
    fireEvent.input(screen.getByRole('textbox', { name: 'Base URL' }), { target: { value: 'https://new.example/v1' } });
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(updateProvider).toHaveBeenCalledTimes(1));
    expect(updateProvider.mock.calls[0][1].custom_headers).toEqual([{ name: 'x-existing-secret', value: null }]);
  });

  test('rejects an empty thinking override and reports API save failures', async () => {
    const updateProvider = vi.spyOn(providerApi, 'updateProvider').mockRejectedValue(new Error('provider update failed'));
    const updateThinking = vi.spyOn(providerApi, 'updateProviderThinkingSettings').mockResolvedValue({ ok: true });
    setup();
    chooseOption(screen.getByRole('combobox', { name: 'Thinking block handling' }), 'Override with custom text');
    fireEvent.submit(document.querySelector('form')!);
    expect((await screen.findByRole('alert')).textContent).toContain('Replacement must be non-empty');
    expect(updateProvider).not.toHaveBeenCalled();
    expect(updateThinking).not.toHaveBeenCalled();

    fireEvent.input(screen.getByRole('textbox', { name: 'Replacement text' }), { target: { value: 'A replacement.' } });
    fireEvent.input(screen.getByRole('textbox', { name: 'Base URL' }), { target: { value: 'https://updated.example/v1' } });
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(updateProvider).toHaveBeenCalledTimes(1));
    expect((await screen.findByRole('alert')).textContent).toContain('Could not update provider configurations.');
    expect(updateThinking).not.toHaveBeenCalled();
  });

  test('retries proxy search after a load error', async () => {
    vi.spyOn(proxyApi, 'proxyOptions')
      .mockRejectedValueOnce(new Error('proxy unavailable'))
      .mockResolvedValue({ proxies: proxyOptions, next_cursor: null });
    setup();
    expect(await screen.findByRole('button', { name: 'Retry loading proxy options' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading proxy options' }));
    await waitFor(() => expect(proxyApi.proxyOptions).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('combobox', { name: 'Egress proxy' }));
    expect(await screen.findByRole('option', { name: 'Primary egress' })).toBeTruthy();
  });
});
