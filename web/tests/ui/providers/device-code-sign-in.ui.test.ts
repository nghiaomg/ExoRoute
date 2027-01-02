import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DeviceCodeOAuthPanelSolid from '../../../src/features/providers/oauth/DeviceCodeOAuthPanel';
import { providerApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const providerId = 'kilocode-provider';

function stubPopup() {
  const popup = { closed: false, close: vi.fn(), location: { href: 'about:blank' }, opener: null as unknown };
  vi.spyOn(window, 'open').mockImplementation(() => popup as unknown as Window);
  return popup;
}

function setup(onConnected = vi.fn(), adapterId = 'kilocode') {
  renderSolid(DeviceCodeOAuthPanelSolid, {
    getProviderId: () => providerId,
    getProviderAdapterId: () => adapterId,
    getProviderName: () => adapterId === 'kiro' ? 'Kiro' : 'Kilo Code',
    getOpen: () => true,
    tr,
    onConnected,
  });
  return { onConnected };
}

function startDeviceFlow(interval = 1) {
  return vi.spyOn(providerApi, 'startProviderAuth').mockResolvedValue({
    flow_id: 'flow-1', authorization_url: 'https://app.kilo.ai/device', method: 'device_code',
    user_code: 'code-1', expires_in: 300, interval,
  });
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('device-code OAuth panel', () => {
  test('shows the approval code and link, polls, then reports the connected account', async () => {
    startDeviceFlow();
    const poll = vi.spyOn(providerApi, 'pollProviderAuth')
      .mockResolvedValueOnce({ status: 'pending', message: 'Waiting for approval' })
      .mockResolvedValue({ status: 'connected' });
    stubPopup();
    const { onConnected } = setup();

    await fireEvent.click(screen.getByRole('button', { name: 'Connect account' }));
    expect(await screen.findByText('code-1')).toBeTruthy();
    expect(screen.getByText('Enter this code on the Kilo Code page to finish sign-in.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open authorization page' }).getAttribute('href')).toBe('https://app.kilo.ai/device');
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1), { timeout: 6000 });
    expect(screen.getByText('Provider sign-in completed and the account is connected.')).toBeTruthy();
    expect(screen.queryByText('code-1')).toBeNull();
    expect(poll).toHaveBeenCalledWith(providerId, 'flow-1');
  }, 15000);

  test('shows a denied sign-in and offers a restart', async () => {
    startDeviceFlow();
    vi.spyOn(providerApi, 'pollProviderAuth').mockResolvedValue({ status: 'failed', message: 'The Kilo Code request was denied; start sign-in again' });
    stubPopup();
    setup();

    await fireEvent.click(screen.getByRole('button', { name: 'Connect account' }));
    expect(await screen.findByText('The Kilo Code request was denied; start sign-in again', {}, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start again' })).toBeTruthy();
  }, 15000);

  test('copies the approval code and supports Kiro token import', async () => {
    startDeviceFlow(3000);
    vi.spyOn(providerApi, 'pollProviderAuth').mockResolvedValue({ status: 'pending' });
    stubPopup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    setup();
    await fireEvent.click(screen.getByRole('button', { name: 'Connect account' }));
    await screen.findByText('code-1');
    await fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('code-1'));
    expect(await screen.findByRole('button', { name: 'Code copied' })).toBeTruthy();

    const importLogin = vi.spyOn(providerApi, 'importKiroLogin').mockResolvedValue({ status: 'connected' });
    cleanupSolid();
    setup(vi.fn(), 'kiro');
    fireEvent.input(screen.getByPlaceholderText('Kiro refresh token'), { target: { value: ' token-value ' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Import token' }));
    await waitFor(() => expect(importLogin).toHaveBeenCalledWith(providerId, 'token-value'));
    expect(screen.getByText('Kiro login imported; the account is connected.')).toBeTruthy();
  }, 15000);
});
