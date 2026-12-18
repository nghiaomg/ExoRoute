import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import App from '../../src/App.svelte';
import ApiKeysPage from '../../src/features/api-keys/DashboardApiKeysPage.svelte';
import DashboardChatPage from '../../src/features/chat/DashboardChatPage.svelte';
import HelpPage from '../../src/features/help/DashboardHelpPage.svelte';
import SettingsPage from '../../src/features/settings/DashboardSettingsPage.svelte';
import { setAdminAccessToken, apiKeyApi, overviewApi, providerApi, settingsApi, statisticsApi, workspaceChatApi } from '../../src/lib/api';
import type { WorkspaceChatModelsResult } from '../../src/lib/types';

// The route bundles are code-split dynamic imports, so a missing or unrunnable
// chunk is a normal production failure. Mock the registry to drive it.
const { loadFeature } = vi.hoisted(() => ({ loadFeature: vi.fn() }));

vi.mock('../../src/lib/feature-registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/feature-registry')>();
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

  test('parameterized api-key-detail route renders detail content instead of the shell skeleton', async () => {
    loadFeature.mockResolvedValue({ default: ApiKeysPage });
    const key = { id: 'gw-key-123', name: 'cloud', enabled: true, created_at: '2026-11-10 17:43:00', last_used_at: null };
    vi.spyOn(apiKeyApi, 'apiKeys').mockResolvedValue({ api_keys: [key], next_cursor: null } as never);
    vi.spyOn(apiKeyApi, 'apiKeyStatistics').mockRejectedValue(new Error('offline'));
    vi.spyOn(statisticsApi, 'statistics').mockRejectedValue(new Error('offline'));
    vi.spyOn(providerApi, 'providers').mockRejectedValue(new Error('offline'));
    setAdminAccessToken('test-token');
    window.history.pushState(null, '', '/api-keys/gw-key-123');
    render(App, {});
    expect(await screen.findByRole('heading', { name: /cloud/ })).toBeTruthy();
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
});
