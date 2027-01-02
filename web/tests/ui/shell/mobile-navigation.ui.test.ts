import { fireEvent, render, screen, waitFor, within } from '../support/ui-testing-library';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import DashboardAppShell from '../../../src/components/layout/DashboardAppShell';
import type { Translate } from '../../../src/lib/format';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

function renderShell(page = 'overview') {
  const onNavigate = vi.fn();
  const { container } = render(DashboardAppShell, {
    props: {
      shell: { page, tr, providerCount: 2, gatewayAddress: '127.0.0.1:8686', locale: 'en' as const },
      actions: { onLocaleChange: () => {}, onNavigate, onSignOut: () => {} },
    },
  });
  return { onNavigate, container };
}

beforeEach(() => localStorage.clear());

describe('mobile app navigation', () => {
  test('renders five bottom tabs with available SVG symbols and marks the active page', () => {
    const { container } = renderShell();
    const tabs = within(screen.getByRole('navigation', { name: 'Main navigation' }));
    for (const label of ['Overview', 'Providers', 'Requests', 'Chat', 'More']) {
      const button = tabs.getByRole('button', { name: label });
      const symbol = button.querySelector('use')?.getAttribute('href');
      expect(symbol && container.querySelector(symbol)).toBeTruthy();
    }
    expect(container.querySelector('.sidebar')?.className).toContain('max-[900px]:hidden');
    expect(tabs.getByRole('button', { name: 'Overview' }).getAttribute('aria-current')).toBe('page');
  });

  test('navigates from a tab and opens and closes More around secondary navigation', async () => {
    const { onNavigate } = renderShell();
    const tabs = within(screen.getByRole('navigation', { name: 'Main navigation' }));
    await fireEvent.click(tabs.getByRole('button', { name: 'Providers' }));
    expect(onNavigate).toHaveBeenCalledWith('providers');

    const more = tabs.getByRole('button', { name: 'More' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await fireEvent.click(more);
    const sheet = await screen.findByRole('dialog', { name: 'Menu' });
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(more.getAttribute('aria-controls')).toBe(sheet.id);
    expect(document.body.style.overflow).toBe('hidden');
    expect(within(sheet).getByRole('button', { name: 'Settings' })).toBeTruthy();
    await fireEvent.click(within(sheet).getByRole('button', { name: 'Combos' }));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('combos'));
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(document.body.style.overflow).toBe('');
  });

  test('marks the actual secondary page and dismisses the sheet on Escape', async () => {
    renderShell('settings');
    const more = screen.getByRole('button', { name: 'More' });
    expect(more.getAttribute('data-active')).toBe('true');
    expect(more.getAttribute('aria-current')).toBeNull();
    await fireEvent.click(more);
    const sheet = await screen.findByRole('dialog', { name: 'Menu' });
    expect(within(sheet).getByRole('button', { name: 'Settings' }).getAttribute('aria-current')).toBe('page');
    await fireEvent(sheet, new Event('cancel', { cancelable: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(more.getAttribute('aria-expanded')).toBe('false');
  });
});
