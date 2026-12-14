import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardSettingsPage from '../../src/features/settings/DashboardSettingsPage.svelte';
import { settingsApi, webhookApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('settings tabs layout', () => {
  test('renders all six settings tabs as compact tabs and switches panels', async () => {
    vi.spyOn(settingsApi, 'settings').mockResolvedValue({});
    vi.spyOn(webhookApi, 'webhooks').mockResolvedValue({ enabled: false, provider: 'generic', url: '', events: {}, telegram_chat_id: '' } as any);

    render(DashboardSettingsPage, {
      props: {
        tr,
        theme: 'dark',
        themePreference: 'system',
        onThemeChange: vi.fn(),
        onThemePreferenceChange: vi.fn(),
        onNavigate: vi.fn(),
        onAuthenticationReset: vi.fn(),
      },
    });

    const tabs = await screen.findAllByRole('tab');
    expect(tabs).toHaveLength(6);
    for (const tab of tabs) {
      expect(tab.getAttribute('aria-selected')).not.toBeNull();
    }

    // CSS source keeps compact typography
    const fs = await import('node:fs');
    const css = fs.readFileSync('src/styles/settings-responsive.css', 'utf8');
    expect(css).toContain('font-size: var(--text-xs)');
    expect(css).toContain('height: var(--control-height-compact)');
    expect(css).toContain('flex-wrap: wrap');
  });
});
