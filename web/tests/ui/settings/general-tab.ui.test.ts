import { screen } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardSettingsPage from '../../../src/features/settings/DashboardSettingsPage';
import { settingsApi } from '../../../src/lib/api';
import type { OperationalSettingsSnapshot, PublicSettings } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const operational: OperationalSettingsSnapshot = { settings: { connect_timeout_ms: 10000, request_timeout_ms: 300000, stream_idle_timeout_ms: 120000, circuit_breaker_enabled: true, circuit_breaker_threshold: 5, circuit_breaker_cooldown_seconds: 30, gateway_max_in_flight: 64, upstream_response_limit_mib: 16, admin_api_max_requests: 300, admin_api_window_seconds: 60, gateway_key_capacity: 5000, gateway_key_refill_tokens: 1, gateway_key_refill_interval_ms: 1, request_log_retention_days: 30, request_log_max_rows: 100000, upstream: {} as never }, revision: 1, overridden: false, source: 'database' };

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
      locale: 'en',
      density: 'comfortable',
      theme: 'light' as never,
      themePreference: 'system' as never,
      onThemeChange: () => {},
      onThemePreferenceChange: () => {},
      onLocaleChange: () => {},
      onDensityChange: () => {},
      onNavigate: () => {},
      onAuthenticationReset: () => {},
    },
  });
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('settings summary row', () => {
  test('general tab shows the gateway summary and log form', async () => {
    vi.spyOn(settingsApi, 'settings').mockResolvedValue(settings);
    vi.spyOn(settingsApi, 'operationalSettings').mockResolvedValue(operational);
    const { container } = renderPage();
    await screen.findByText(/Log retention \(days\)/);

    const text = document.body.textContent ?? '';
    // Host and port stay together; nothing repeats the same fact twice.
    expect(text).toContain('Gateway & logs');
    expect(text).toContain('Settings');
    expect(text).toContain('127.0.0.1');
    expect(text).toContain('Log retention (days)');
    expect(container.querySelectorAll('.stat-kpi-pulse').length).toBe(0);
    expect(container.querySelector('.stats-grid')).toBeNull();

  });

  test('general panel renders with auth off', async () => {
    vi.spyOn(settingsApi, 'settings').mockResolvedValue({ ...settings, admin_password_configured: false });
    vi.spyOn(settingsApi, 'operationalSettings').mockResolvedValue(operational);
    renderPage();
    await screen.findByText(/Log retention \(days\)/);
    expect(document.body.textContent).toContain('Gateway & logs');
    expect(document.body.textContent).toContain('Maximum log rows');
  });
});
