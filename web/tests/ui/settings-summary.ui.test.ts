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

    const summary = await screen.findByLabelText('Settings overview');
    const text = summary.textContent ?? '';
    // Host and port stay together; nothing repeats the same fact twice.
    expect(text).toContain('127.0.0.1:8686');
    expect(text).toContain('On');
    expect(text).toContain('LMDB');
    expect(text).toContain('exoroute.lmdb');
    expect(container.querySelectorAll('.stat-kpi-pulse').length).toBe(0);
    expect(container.querySelector('.stats-grid')).toBeNull();

    // The detailed read-only fields below the summary are untouched.
    expect(await screen.findByText('database_path')).toBeTruthy();
  });

  test('auth off still renders the summary with a dash', async () => {
    vi.spyOn(settingsApi, 'settings').mockResolvedValue({ ...settings, admin_password_configured: false });
    renderPage();
    const summary = await screen.findByLabelText('Settings overview');
    expect(summary.textContent ?? '').toContain('127.0.0.1:8686');
    expect(summary.textContent ?? '').toContain('—');
  });
});
