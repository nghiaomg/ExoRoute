import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import CodexOAuthPanelSolid from '../../../src/features/providers/oauth/CodexOAuthPanel';
import { providerApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

function setup(adapterId = 'openai', onConnected = vi.fn()) {
  renderSolid(CodexOAuthPanelSolid, {
    getProviderId: () => adapterId === 'antigravity' ? 'antigravity-main' : 'openai-codex',
    getProviderAdapterId: () => adapterId,
    getProviderName: () => adapterId === 'antigravity' ? 'Antigravity' : 'OpenAI Codex',
    getOpen: () => true,
    tr,
    onConnected,
  });
  return { onConnected };
}

function startOAuth() {
  return vi.spyOn(providerApi, 'startProviderAuth').mockResolvedValue({
    flow_id: 'flow-1',
    authorization_url: 'https://auth.example.test/authorize?state=state-1',
    method: 'authorization_code',
  });
}

function stubPopup() {
  const popup = { closed: false, close: vi.fn(), location: { href: 'about:blank' }, opener: null as unknown };
  vi.spyOn(window, 'open').mockImplementation(() => popup as unknown as Window);
  return popup;
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('Codex OAuth panel', () => {
  test('starts auth, accepts a raw callback code, and refreshes provider accounts', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const start = startOAuth();
    vi.spyOn(providerApi, 'providerAuthStatus').mockResolvedValue({ status: 'pending' });
    const complete = vi.spyOn(providerApi, 'completeProviderAuthCallbackForFlow').mockResolvedValue({ flow_id: 'flow-1', provider_id: 'openai-codex', status: 'connected' });
    const { onConnected } = setup();

    await fireEvent.click(screen.getByRole('button', { name: 'Connect account' }));
    expect(await screen.findByRole('dialog', { name: 'Connect account' })).toBeTruthy();
    expect(start).toHaveBeenCalledWith('openai-codex');
    expect(screen.getAllByRole('link', { name: 'Open authorization page' })[0].getAttribute('href')).toBe('https://auth.example.test/authorize?state=state-1');

    await fireEvent.input(screen.getByPlaceholderText('Paste the callback URL or authorization code'), { target: { value: ' auth-code ' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Complete sign-in' }));
    await waitFor(() => expect(complete).toHaveBeenCalledWith(
      'openai-codex',
      'flow-1',
      'http://localhost:1455/auth/callback?code=auth-code&state=state-1',
    ));
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(document.querySelector('dialog')?.open).toBe(false);
  });

  test('finishes automatically when the provider status becomes connected', async () => {
    const popup = stubPopup();
    startOAuth();
    const status = vi.spyOn(providerApi, 'providerAuthStatus').mockResolvedValue({ status: 'connected' });
    const { onConnected } = setup();

    await fireEvent.click(screen.getByRole('button', { name: 'Connect account' }));
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(popup.location.href).toBe('https://auth.example.test/authorize?state=state-1');
    expect(popup.opener).toBeNull();
    expect(status).toHaveBeenCalledWith('openai-codex', 'flow-1');
    expect(document.querySelector('dialog')?.open).toBe(false);
  });

  test('shows callback completion failures and lets the operator retry', async () => {
    stubPopup();
    startOAuth();
    vi.spyOn(providerApi, 'providerAuthStatus').mockResolvedValue({ status: 'pending' });
    vi.spyOn(providerApi, 'completeProviderAuthCallbackForFlow').mockRejectedValue(new Error('The callback could not be completed'));
    setup();

    await fireEvent.click(screen.getByRole('button', { name: 'Connect account' }));
    await screen.findByRole('dialog', { name: 'Connect account' });
    await fireEvent.input(screen.getByPlaceholderText('Paste the callback URL or authorization code'), { target: { value: 'https://localhost:1455/auth/callback?code=bad' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Complete sign-in' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Connect account' })).toBeTruthy();
  });

  test('imports a pasted Antigravity CLI token payload', async () => {
    const importLogin = vi.spyOn(providerApi, 'importAntigravityCliLogin').mockResolvedValue({ status: 'connected' });
    const { onConnected } = setup('antigravity');

    await fireEvent.click(screen.getByRole('button', { name: 'Import Antigravity CLI login' }));
    await fireEvent.input(screen.getByPlaceholderText('{"token":{"access_token":"…","refresh_token":"…","expiry":"…"}}'), { target: { value: '{"token":{"refresh_token":"agy-refresh"}}' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Import CLI login' }));
    await waitFor(() => expect(importLogin).toHaveBeenCalledWith('antigravity-main', '{"token":{"refresh_token":"agy-refresh"}}'));
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
  });

  test('supports Antigravity local-login auto detection', async () => {
    const importLogin = vi.spyOn(providerApi, 'importAntigravityCliLogin').mockResolvedValue({ status: 'connected' });
    const { onConnected } = setup('antigravity');

    await fireEvent.click(screen.getByRole('button', { name: 'Import Antigravity CLI login' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Auto-detect local login' }));
    await waitFor(() => expect(importLogin).toHaveBeenCalledWith('antigravity-main', undefined));
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
  });
});
