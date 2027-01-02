import { fireEvent, screen, within } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardSettingsPage from '../../../src/features/settings/DashboardSettingsPage';
import { settingsApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key) => key;
afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('settings tabs', () => {
  test('selecting a tab marks it active and shows its panel', async () => {
    vi.spyOn(settingsApi, 'settings').mockResolvedValue({ host: '127.0.0.1', port: 8686 });
    vi.spyOn(settingsApi, 'operationalSettings').mockReturnValue(new Promise(() => {}));
    render(DashboardSettingsPage, {
      props: {
        tr, locale: 'en', theme: 'light', themePreference: 'system', density: 'comfortable',
        onThemeChange: vi.fn(), onThemePreferenceChange: vi.fn(), onLocaleChange: vi.fn(),
        onDensityChange: vi.fn(), onNavigate: vi.fn(), onAuthenticationReset: vi.fn(),
      },
    });
    await screen.findByRole('tabpanel', { name: 'General' });
    const tabs = within(screen.getByRole('tablist', { name: 'Settings groups' }));
    expect(tabs.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'General', 'Resource limits', 'Output styles', 'Alerts', 'Appearance', 'Database', 'Change history',
    ]);

    const appearance = tabs.getByRole('tab', { name: 'Appearance' });
    await fireEvent.click(appearance);

    expect(appearance.getAttribute('aria-selected')).toBe('true');
    expect(tabs.getByRole('tab', { name: 'General' }).getAttribute('aria-selected')).toBe('false');
    const panel = screen.getByRole('tabpanel', { name: 'Appearance' });
    expect(panel.id).toBe(appearance.getAttribute('aria-controls'));
    expect(within(panel).getByRole('radiogroup', { name: 'Theme' })).toBeTruthy();
  });
});
