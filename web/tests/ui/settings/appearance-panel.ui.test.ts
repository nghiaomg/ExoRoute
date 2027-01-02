import { fireEvent, screen, within } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import AppearancePanel from '../../../src/features/settings/AppearancePanel';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key) => key;
afterEach(cleanupSolid);

function renderAppearance(themePreference: 'system' | 'light' | 'dark' = 'system') {
  const onThemePreferenceChange = vi.fn();
  const onLocaleChange = vi.fn();
  const onDensityChange = vi.fn();
  render(AppearancePanel, {
    props: {
      tr,
      locale: 'en',
      theme: 'light',
      themePreference,
      density: 'comfortable',
      onThemePreferenceChange,
      onLocaleChange,
      onDensityChange,
    },
  });
  return { onThemePreferenceChange, onLocaleChange, onDensityChange };
}

describe('appearance panel', () => {
  test('offers System, Classic and Dark as separate theme radios', () => {
    renderAppearance();
    const group = screen.getByRole('radiogroup', { name: 'Theme' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios.map((radio) => radio.getAttribute('value'))).toEqual(['system', 'light', 'dark']);
    expect(screen.getByRole('radio', { name: /System theme/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Classic/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Dark/ })).toBeTruthy();
    expect(screen.queryByText(/Tokyo Night|Claude|Catppuccin/)).toBeNull();
  });

  test('selecting a theme routes through the preference callback', async () => {
    const { onThemePreferenceChange } = renderAppearance('system');
    await fireEvent.click(screen.getByRole('radio', { name: /Classic/ }));
    expect(onThemePreferenceChange).toHaveBeenCalledWith('light');
  });

  test('choosing Dark routes the dark preference, not Classic', async () => {
    const { onThemePreferenceChange } = renderAppearance('light');
    await fireEvent.click(screen.getByRole('radio', { name: /Dark/ }));
    expect(onThemePreferenceChange).toHaveBeenLastCalledWith('dark');
  });

  test('locale and density are segmented controls', async () => {
    const { onLocaleChange, onDensityChange } = renderAppearance();
    await fireEvent.click(screen.getByRole('button', { name: 'Tiếng Việt' }));
    expect(onLocaleChange).toHaveBeenCalledWith('vi');
    await fireEvent.click(screen.getByRole('button', { name: 'Compact' }));
    expect(onDensityChange).toHaveBeenCalledWith('compact');
  });
});
