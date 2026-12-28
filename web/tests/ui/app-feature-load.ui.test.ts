import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import App from '../../src/App.svelte';
import ApiKeysPage from '../../src/features/api-keys/DashboardApiKeysPage.svelte';
import DashboardChatPage from '../../src/features/chat/DashboardChatPage.svelte';
import HelpPage from '../../src/features/help/DashboardHelpPageSolid';
import DashboardQuotaPageSolid from '../../src/features/quota/DashboardQuotaPageSolid';
import DashboardProxiesPageSolid from '../../src/features/proxies/DashboardProxiesPageSolid';
import SettingsPage from '../../src/features/settings/DashboardSettingsPage.svelte';
import { setAdminAccessToken, apiKeyApi, overviewApi, providerApi, quotaApi, settingsApi, statisticsApi, workspaceChatApi } from '../../src/lib/api';
import { proxyApi } from '../../src/lib/api/proxies';
import type { WorkspaceChatModelsResult } from '../../src/lib/types';

// The route bundles are code-split dynamic imports, so a missing or unrunnable
// chunk is a normal production failure. Mock the registry to drive it.
const { loadFeature } = vi.hoisted(() => ({ loadFeature: vi.fn() }));

vi.mock('../../src/app/feature-registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/app/feature-registry')>();
  return {
    ...actual,
    featureComponentLoader: (page: string) => () => loadFeature(page),
  };
});

vi.mock('../../src/lib/auth-flow', () => ({
  restoreSessionOnce: async () => ({ kind: 'ready', authenticated: true, mustChangePassword: false }),
  createSessionRetryCountdown: () => ({ start: () => {}, stop: () => {} }),
}));

const modelsResult: WorkspaceChatModelsResult = {
  models: [{ provider_id: 'opencode-go', model: 'minimax-m3', id: 'ocg/minimax-m3' }],
  truncated: false,
};

let chunkAvailable = true;

afterEach(() => {
  vi.restoreAllMocks();
  setAdminAccessToken('');
  window.history.pushState(null, '', '/');
  chunkAvailable = true;
});

describe('dashboard feature loading', () => {
  test('document title follows the current page', async () => {
    loadFeature.mockImplementation(async (page: string) => ({
      default: page === 'help' ? HelpPage : SettingsPage,
    }));
    vi.spyOn(settingsApi, 'settings').mockRejectedValue(new Error('offline'));
    vi.spyOn(settingsApi, 'operationalSettings').mockRejectedValue(new Error('offline'));
    vi.spyOn(settingsApi, 'gatewayResourceLimits').mockRejectedValue(new Error('offline'));
    setAdminAccessToken('test-token');
    window.history.pushState(null, '', '/settings');
    render(App, {});

    await waitFor(() => expect(document.title).toBe('Settings · ExoRoute'));

    window.history.pushState(null, '', '/help');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => expect(document.title).toBe('Help Center · ExoRoute'));
  });

  test.each([
    ['api-keys', '/api-keys', ApiKeysPage, 'API keys'],
    ['settings', '/settings', SettingsPage, 'Settings'],
    ['help', '/help', HelpPage, 'Help Center'],
  ] as const)('%s renders its page content inside the dashboard shell', async (page, path, component, heading) => {
    loadFeature.mockResolvedValue({ default: component });

    if (page === 'api-keys') {
      vi.spyOn(apiKeyApi, 'allApiKeys').mockRejectedValue(new Error('offline'));
      vi.spyOn(statisticsApi, 'statistics').mockRejectedValue(new Error('offline'));
      vi.spyOn(providerApi, 'providers').mockRejectedValue(new Error('offline'));
    } else if (page === 'settings') {
      vi.spyOn(settingsApi, 'settings').mockRejectedValue(new Error('offline'));
      vi.spyOn(settingsApi, 'operationalSettings').mockRejectedValue(new Error('offline'));
      vi.spyOn(settingsApi, 'gatewayResourceLimits').mockRejectedValue(new Error('offline'));
    } else {
      vi.spyOn(overviewApi, 'overview').mockRejectedValue(new Error('offline'));
      vi.spyOn(statisticsApi, 'statistics').mockRejectedValue(new Error('offline'));
    }

    setAdminAccessToken('test-token');
    window.history.pushState(null, '', path);
    render(App, {});

    expect(await screen.findByRole('heading', { name: heading })).toBeTruthy();
  });

  test('a failed feature import offers Retry instead of a permanent loading screen', async () => {
    chunkAvailable = false;
    loadFeature.mockImplementation(() =>
      chunkAvailable
        ? Promise.resolve({ default: DashboardChatPage })
        : Promise.reject(new Error('Failed to fetch dynamically imported module')),
    );
    vi.spyOn(workspaceChatApi, 'chatModels').mockResolvedValue(modelsResult);
    setAdminAccessToken('test-token');
    window.history.pushState(null, '', '/chat');

    render(App, {});

    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    // A page the browser memoized as a failed chunk needs a document reload.
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeTruthy();
    expect(screen.getByText('Could not load this page.')).toBeTruthy();
    // The unrecoverable state this guards against was an unexplained spinner.
    expect(screen.queryByText(/Loading/i)).toBeNull();

    chunkAvailable = true;
    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(screen.getByText('Test models through the gateway before wiring them into production.')).toBeTruthy());
  });

  test('quota renders through its Solid route chunk', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(quotaApi, 'providerUsage').mockResolvedValue({ accounts: [], next_cursor: null });
    loadFeature.mockImplementation(async (page: string) => ({
      default: page === 'quota' ? DashboardQuotaPageSolid : SettingsPage,
    }));
    setAdminAccessToken('test-token');
    window.history.pushState(null, '', '/quota');
    render(App, {});

    expect(await screen.findByRole('heading', { name: 'Quota' })).toBeTruthy();
    await waitFor(() => expect(screen.getByText('No providers configured.')).toBeTruthy());
    expect(loadFeature).toHaveBeenCalledWith('quota');
  });

  test('proxies renders through its Solid route chunk', async () => {
    vi.spyOn(proxyApi, 'proxies').mockResolvedValue([]);
    vi.spyOn(proxyApi, 'proxyOptions').mockResolvedValue({ proxies: [], next_cursor: null });
    loadFeature.mockResolvedValue({ default: DashboardProxiesPageSolid });
    setAdminAccessToken('test-token');
    window.history.pushState(null, '', '/proxies');
    render(App, {});

    expect(await screen.findByRole('heading', { name: 'Proxies', level: 1 })).toBeTruthy();
    await waitFor(() => expect(screen.getByText('No proxies configured yet.')).toBeTruthy());
    expect(loadFeature).toHaveBeenCalledWith('proxies');
  });

  test('help renders through its Solid route chunk', async () => {
    vi.spyOn(overviewApi, 'overview').mockRejectedValue(new Error('offline'));
    vi.spyOn(statisticsApi, 'statistics').mockRejectedValue(new Error('offline'));
    loadFeature.mockResolvedValue({ default: HelpPage });
    setAdminAccessToken('test-token');
    window.history.pushState(null, '', '/help');
    render(App, {});

    expect(await screen.findByRole('heading', { name: 'Help Center' })).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('region', { name: 'Gateway endpoint' })).toBeTruthy());
    expect(loadFeature).toHaveBeenCalledWith('help');
  });
});
