import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardHelpPageSolid from '../../../src/features/help/DashboardHelpPage';
import { overviewApi, providerApi, settingsApi, statisticsApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import type { GatewayApiKey, Provider } from '../../../src/lib/types';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

function provider(id: string, keyCount: number): Provider {
  return {
    id,
    adapter_id: 'generic',
    name: id,
    base_url: 'http://127.0.0.1:9/v1',
    enabled: true,
    auth_type: 'none',
    api_key_count: keyCount,
    preferred_protocol: 'chat_completions',
    supported_protocols: ['chat_completions'],
  };
}

function apiKey(id: string, enabled: boolean): GatewayApiKey {
  return {
    id,
    name: id,
    enabled,
    created_at: '2026-11-10 17:43:00',
    request_count: 1,
  };
}

function setupApi(providers: Provider[], keys: GatewayApiKey[]): void {
  vi.spyOn(overviewApi, 'overview').mockResolvedValue({
    provider_count: providers.length,
    api_key_count: keys.length,
    enabled_api_key_count: keys.filter((k) => k.enabled).length,
    combo_count: 1,
    route_count: 1,
    request_count: 10,
    dropped_request_logs: 0,
    uptime_seconds: 100,
  });
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture());
  vi.spyOn(settingsApi, 'settings').mockResolvedValue({ host: '127.0.0.1', port: 8686 });
  vi.spyOn(providerApi, 'providers').mockResolvedValue(providers);
}

function renderPage() {
  return renderSolid(DashboardHelpPageSolid, { tr, locale: 'en', onNavigate: () => {} });
}

function healthSection(): HTMLElement {
  const section = screen.getByRole('region', { name: 'Configuration health' });
  return section as HTMLElement;
}

function healthTile(label: string): HTMLElement {
  const section = healthSection();
  const button = Array.from(section?.querySelectorAll('button') ?? []).find((item) =>
    item.textContent?.includes(label),
  );
  if (!button) throw new Error(`health tile not rendered: ${label}`);
  return button as HTMLElement;
}

afterEach(() => {
  cleanupSolid();
  vi.restoreAllMocks();
});

describe('Help page configuration health', () => {
  test('renders real provider/key metrics and never fabricates a cooldown count', async () => {
    // Two enabled providers without keys and one enabled key.
    setupApi(
      [provider('with-key', 1), provider('keyless-a', 0), provider('keyless-b', 0)],
      [apiKey('active', true), apiKey('disabled-a', false), apiKey('disabled-b', false)],
    );
    renderPage();

    await waitFor(() => {
      expect(healthTile('Providers without API keys').querySelector('strong')?.textContent).toBe('2');
      expect(healthTile('Active API keys').querySelector('strong')?.textContent).toBe('1');
    });

    expect(screen.queryByText('Providers in cooldown')).toBeNull();
    expect(healthSection().textContent).not.toContain('Providers in cooldown');
  });

  test('a zero keyless count is a real metric, not a fabricated cooldown tile', async () => {
    setupApi([provider('with-key', 1)], [apiKey('active', true)]);
    renderPage();

    await waitFor(() => {
      expect(healthTile('Providers without API keys').querySelector('strong')?.textContent).toBe('0');
    });
    expect(healthSection().querySelectorAll('button').length).toBe(3);
    expect(screen.queryByText('Providers in cooldown')).toBeNull();
  });
});

describe('Help interactions', () => {
  test('search filters help topics and status codes and can be cleared', async () => {
    setupApi([], []);
    renderPage();

    const search = screen.getByRole('searchbox', { name: 'Search help topics' });
    await fireEvent.input(search, { target: { value: 'backup' } });
    expect(await screen.findByText('How do I back up my configuration?')).toBeTruthy();
    expect(screen.queryByText('How does failover between providers work?')).toBeNull();

    await fireEvent.input(search, { target: { value: '429' } });
    expect(await screen.findByText('Too many requests')).toBeTruthy();
    expect(screen.queryByText('Unauthorized')).toBeNull();

    await fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(await screen.findByText('How does failover between providers work?')).toBeTruthy();
  });

  test('protocol tiles reveal the complete URL and authentication header', async () => {
    setupApi([], []);
    renderPage();

    await fireEvent.click(screen.getByRole('button', { name: /POST .*\/v1\/chat\/completions/ }));
    expect(await screen.findByText(/\/v1\/chat\/completions/, { selector: 'strong' })).toBeTruthy();
    expect(screen.getByText('Authorization: Bearer <KEY>')).toBeTruthy();
  });

  test('diagnostic preview opens as a dialog and closes cleanly', async () => {
    setupApi([], []);
    renderPage();

    await fireEvent.click(screen.getAllByRole('button', { name: 'Copy diagnostics' })[0]);
    const dialog = await screen.findByRole('dialog', { name: 'Diagnostic bundle' });
    expect(dialog.textContent).toContain('No secrets are included in this report.');

    await fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Diagnostic bundle' })).toBeNull());
  });
});
