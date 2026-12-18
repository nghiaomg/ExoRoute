import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ProviderRoutingPanel from '../../src/features/providers/ProviderRoutingPanel.svelte';
import { providerApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';
import type { Provider, ProviderModelRoutingPage } from '../../src/lib/types';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const provider = { id: 'openrouter', adapter_id: 'openrouter' } as Provider;
const model = 'qwen/qwen4-35b-a3b';

function page(): ProviderModelRoutingPage {
  return {
    next_cursor: null,
    models: [{
      model,
      effective_upstream_protocol: 'chat_completions',
      override_protocol: null,
      routing_configured: true,
      provider_routing: { only: ['darkbloom/int4'], allow_fallbacks: false },
    }],
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('OpenRouter provider routing panel', () => {
  test('edits the endpoint slug list and saves it without losing other routing fields', async () => {
    vi.spyOn(providerApi, 'providerModelRouting').mockResolvedValue(page());
    const save = vi.spyOn(providerApi, 'updateProviderModelProviderRouting').mockResolvedValue({ ok: true });

    render(ProviderRoutingPanel, { props: { provider, tr } });

    expect(await screen.findByText(model)).toBeTruthy();
    const input = screen.getByRole('textbox', { name: 'Provider slugs (comma separated)' }) as HTMLInputElement;
    expect(input.value).toBe('darkbloom/int4');

    await fireEvent.input(input, { target: { value: 'darkbloom/int4, anthropic' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(save).toHaveBeenCalledWith('openrouter', model, expect.objectContaining({
        only: ['darkbloom/int4', 'anthropic'],
        allow_fallbacks: false,
      }));
    });
  });

  test('rejects malformed slugs before calling the API', async () => {
    vi.spyOn(providerApi, 'providerModelRouting').mockResolvedValue(page());
    const save = vi.spyOn(providerApi, 'updateProviderModelProviderRouting');

    render(ProviderRoutingPanel, { props: { provider, tr } });
    const input = await screen.findByRole('textbox', { name: 'Provider slugs (comma separated)' });
    await fireEvent.input(input, { target: { value: 'not a slug' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(save).not.toHaveBeenCalled();
  });
});
