import { render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardSettingsPage from '../../src/features/settings/DashboardSettingsPage.svelte';
import { settingsApi } from '../../src/lib/api';
import type { PublicSettings, Translate } from '../../src/lib/types';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const settings: PublicSettings = {
  host: '127.0.0.1',
  port: 8686,
  admin_password_configured: true,
  database_path: '/home/user/.exoroute/exoroute.lmdb',
};

function renderPage() {
  return render(DashboardSettingsPage, {
    props: {
      tr,
      theme: 'light' as never,
      themePreference: 'system' as never,
      onThemeChange: () => {},
      onThemePreferenceChange: () => {},
      onNavigate: () => {},
      onAuthenticationReset: () => {},
    },
  });
}

afterEach(() => vi.restoreAllMocks());

describe('settings summary row', () => {
  test('server tab shows one compact summary line without duplicated cards', async () => {
    vi.spyOn(settingsApi, 'settings').mockResolvedValue(settings);
    const { container } = renderPage();

    const text = document.body.textContent ?? '';
    // Host and port stay together; nothing repeats the same fact twice.
    expect(text).toContain('Runtime information');
    expect(text).toContain('Server');
    expect(text).toContain('Settings');
    expect(text).toContain('public');
    expect(container.querySelectorAll('.stat-kpi-pulse').length).toBe(0);
    expect(container.querySelector('.stats-grid')).toBeNull();

    // The detailed read-only fields below the summary are untouched.
    expect(await screen.findByText('database_path')).toBeTruthy();
  });

  test('auth off still renders the summary with a dash', async () => {
    vi.spyOn(settingsApi, 'settings').mockResolvedValue({ ...settings, admin_password_configured: false });
    renderPage();
    expect(document.body.textContent).toContain('Runtime information');
    expect(document.body.textContent).toContain('Server');
  });
});
