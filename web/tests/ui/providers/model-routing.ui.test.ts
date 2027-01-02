import { chooseOption } from '../support/select-helpers';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ProviderModelRoutingSolid from '../../../src/features/providers/models/ProviderModelRouting';
import { providerApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import type { Provider, ProviderModelRoutingPage } from '../../../src/lib/types';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const provider: Provider = {
  id: 'openai-main', adapter_id: 'openai', name: 'OpenAI', base_url: 'https://api.openai.com/v1', enabled: true,
  auth_type: 'bearer', preferred_protocol: 'chat_completions', supported_protocols: ['chat_completions', 'responses'],
  capabilities: { model_protocol_routing: true, supported_upstream_protocols: ['chat_completions', 'responses'] },
};
const initialPage: ProviderModelRoutingPage = {
  models: [{ model: 'gpt-4.1', effective_upstream_protocol: 'chat_completions', override_protocol: null, routing_configured: true }],
  supported_protocols: ['chat_completions', 'responses'],
};

afterEach(() => {
  cleanupSolid();
  vi.restoreAllMocks();
});

describe('provider model routing', () => {
  test('saves a model protocol override and reloads the effective value', async () => {
    const load = vi.spyOn(providerApi, 'providerModelRouting')
      .mockResolvedValueOnce(initialPage)
      .mockResolvedValue({ models: [{ ...initialPage.models[0], effective_upstream_protocol: 'responses', override_protocol: 'responses' }], supported_protocols: ['chat_completions', 'responses'] });
    const save = vi.spyOn(providerApi, 'updateProviderModelRouting').mockResolvedValue({ ok: true });
    renderSolid(ProviderModelRoutingSolid, { provider, tr });

    const selector = await screen.findByRole('combobox', { name: 'Protocol override for gpt-4.1' });
    chooseOption(selector, 'Responses');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('openai-main', 'gpt-4.1', 'responses'));
    expect((await screen.findByRole('status')).textContent).toContain('Protocol override saved.');
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Responses', { selector: 'strong' })).toBeTruthy();
  });

  test('clears a saved override', async () => {
    const page: ProviderModelRoutingPage = {
      models: [{ model: 'gpt-4.1', effective_upstream_protocol: 'responses', override_protocol: 'responses', routing_configured: true }],
      supported_protocols: ['chat_completions', 'responses'],
    };
    vi.spyOn(providerApi, 'providerModelRouting').mockResolvedValue(page);
    const save = vi.spyOn(providerApi, 'updateProviderModelRouting').mockResolvedValue({ ok: true });
    renderSolid(ProviderModelRoutingSolid, { provider, tr });
    await screen.findByRole('combobox', { name: 'Protocol override for gpt-4.1' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear override' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('openai-main', 'gpt-4.1', null));
    expect((await screen.findByRole('status')).textContent).toContain('Protocol override cleared.');
  });

  test('supports cursor pagination and hides for unsupported providers', async () => {
    const load = vi.spyOn(providerApi, 'providerModelRouting')
      .mockResolvedValueOnce({ ...initialPage, next_cursor: 'next' })
      .mockResolvedValue({ models: [{ model: 'gpt-4o', effective_upstream_protocol: null, override_protocol: null, routing_configured: false }], supported_protocols: ['chat_completions', 'responses'] });
    renderSolid(ProviderModelRoutingSolid, { provider, tr });
    await screen.findByText('gpt-4.1');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('gpt-4o');
    expect(load).toHaveBeenLastCalledWith('openai-main', { cursor: 'next', limit: 50, signal: expect.any(AbortSignal) });
    expect(screen.getByText('Page 2')).toBeTruthy();

    cleanupSolid();
    const unsupported = { ...provider, id: 'no-routing', capabilities: { model_protocol_routing: false } } as Provider;
    renderSolid(ProviderModelRoutingSolid, { provider: unsupported, tr });
    expect(screen.queryByText('Model protocol routing')).toBeNull();
  });

  test('reports unsupported stored protocols and disables save', async () => {
    const page: ProviderModelRoutingPage = {
      models: [{ model: 'gpt-4.1', effective_upstream_protocol: 'messages', override_protocol: 'messages', routing_configured: true }],
      supported_protocols: ['chat_completions', 'responses'],
    };
    vi.spyOn(providerApi, 'providerModelRouting').mockResolvedValue(page);
    renderSolid(ProviderModelRoutingSolid, { provider, tr });
    await screen.findByText('The saved protocol is no longer supported. Choose a supported value or clear the override.');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
