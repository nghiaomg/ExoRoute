import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import CommandCodeAuthAssistPanel from '../../../src/features/providers/oauth/CommandCodeAuthAssistPanel';
import { providerApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const providerId = 'command-code-provider';
const authUrl = 'https://commandcode.ai/studio/auth/cli?callback=http%3A%2F%2Flocalhost%3A5959%2Fcallback&state=abc123';

function setup(onConnected = vi.fn()) {
  renderSolid(CommandCodeAuthAssistPanel, { getProviderId: () => providerId, tr, onConnected });
  return onConnected;
}

function stubPopup() {
  const openerSentinel = { label: 'dashboard-opener' } as unknown as Window;
  const navigations: Array<{ url: string; openerAtNavigation: unknown }> = [];
  const popup = {
    closed: false,
    opener: openerSentinel as unknown,
    close: vi.fn(() => { popup.closed = true; }),
    location: { assign: vi.fn((url: string) => navigations.push({ url, openerAtNavigation: popup.opener })) },
  };
  vi.spyOn(window, 'open').mockImplementation(() => popup as unknown as Window);
  return { popup, navigations, openerSentinel };
}

function startAuth(url = authUrl) {
  return vi.spyOn(providerApi, 'startProviderApiKeyAuth').mockResolvedValue({
    flow_id: 'flow-1', auth_url: url, callback_url: 'http://localhost:5959/callback', expires_at_ms: Date.now() + 300_000,
  });
}

function keepPollingPending() {
  return vi.spyOn(providerApi, 'providerApiKeyAuthStatus').mockResolvedValue({ status: 'pending' });
}

async function connect() {
  await fireEvent.click(screen.getByRole('button', { name: 'Connect with Command Code Studio' }));
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('Command Code API-key assist', () => {
  test('clears popup.opener before navigating to the Studio authorization URL', async () => {
    const { popup, navigations, openerSentinel } = stubPopup();
    const start = startAuth();
    keepPollingPending();
    setup();

    expect(popup.opener).toBe(openerSentinel);
    await connect();
    await waitFor(() => expect(navigations).toHaveLength(1));
    expect(start).toHaveBeenCalledWith(providerId);
    expect(navigations[0]).toEqual({ url: authUrl, openerAtNavigation: null });
    expect(popup.opener).toBeNull();
    expect(await screen.findByText('Finish setting up in the new window. ExoRoute will save the key after the callback returns.')).toBeTruthy();
  });

  test('reports blocked popups without starting an auth flow', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const start = startAuth();
    setup();

    await connect();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Allow pop-ups to connect with Command Code Studio.')).toBeTruthy();
    expect(start).not.toHaveBeenCalled();
  });

  test('closes the popup and reports an empty auth URL', async () => {
    const { popup, navigations } = stubPopup();
    startAuth('');
    const status = keepPollingPending();
    setup();

    await connect();

    expect(await screen.findByText('Could not start Command Code Studio sign-in.')).toBeTruthy();
    expect(popup.close).toHaveBeenCalled();
    expect(navigations).toHaveLength(0);
    expect(status).not.toHaveBeenCalled();
  });

  test('saves a received key and refreshes provider credentials', async () => {
    stubPopup();
    startAuth();
    vi.spyOn(providerApi, 'providerApiKeyAuthStatus').mockResolvedValue({ status: 'received' });
    const apply = vi.spyOn(providerApi, 'applyProviderApiKeyAuth').mockResolvedValue({ status: 'applied' });
    const onConnected = setup();

    await connect();

    await waitFor(() => expect(apply).toHaveBeenCalledWith(providerId, 'flow-1'), { timeout: 4000 });
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Command Code API key saved.')).toBeTruthy();
  });

  test('keeps a received flow available to retry when saving fails', async () => {
    stubPopup();
    startAuth();
    vi.spyOn(providerApi, 'providerApiKeyAuthStatus').mockResolvedValue({ status: 'received' });
    const apply = vi.spyOn(providerApi, 'applyProviderApiKeyAuth')
      .mockRejectedValueOnce(new Error('secure storage unavailable'))
      .mockResolvedValue({ status: 'applied' });
    const onConnected = setup();

    await connect();

    await screen.findByRole('alert', {}, { timeout: 4000 });
    await fireEvent.click(screen.getByRole('button', { name: 'Retry saving key' }));
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
  });

  test('offers manual entry after a failed Studio authorization', async () => {
    const { popup } = stubPopup();
    startAuth();
    vi.spyOn(providerApi, 'providerApiKeyAuthStatus').mockResolvedValue({ status: 'failed' });
    const onConnected = setup();

    await connect();

    expect(await screen.findByText('Studio sign-in expired. Add the API key manually.', {}, { timeout: 4000 })).toBeTruthy();
    expect(popup.close).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Connect with Command Code Studio' })).toBeTruthy();
    expect(onConnected).not.toHaveBeenCalled();
  });
});
