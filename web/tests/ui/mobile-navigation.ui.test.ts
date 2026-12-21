import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import DashboardAppShell from '../../src/components/layout/DashboardAppShell.svelte';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

globalThis.renderShell = function renderShell(onNavigate = vi.fn()): { onNavigate: ReturnType<typeof vi.fn>; container: HTMLElement } {
  const { container } = render(DashboardAppShell, {
    props: {
      shell: { page: 'overview', tr, providerCount: 2, gatewayAddress: '127.0.0.1:8686', locale: 'en' as const },
      actions: { onLocaleChange: () => {}, onNavigate, onSignOut: () => {} },
    },
  });
  return { onNavigate, container };
}

beforeEach(() => localStorage.clear());

describe('mobile app navigation', () => {
  test('renders the bottom tabs and hides the desktop rail on small screens', () => {
    const { container } = renderShell();
    globalThis.tabs = screen.getByRole('navigation', { name: 'Main navigation' });
    for (const label of ['Overview', 'Providers', 'Requests', 'Chat', 'More']) {
      expect(within(tabs).getByRole('button', { name: label })).toBeTruthy();
    }
    expect(container.querySelector('.sidebar')?.className).toContain('max-[900px]:hidden');
    expect(within(tabs).getByRole('button', { name: 'Overview' }).getAttribute('aria-current')).toBe('page');
  });

  test('navigates from a tab and opens the more sheet for the remaining pages', async () => {
    const { onNavigate } = renderShell();
    globalThis.tabs = screen.getByRole('navigation', { name: 'Main navigation' });
    await fireEvent.click(within(tabs).getByRole('button', { name: 'Providers' }));
    expect(onNavigate).toHaveBeenCalledWith('providers');

    await fireEvent.click(within(tabs).getByRole('button', { name: 'More' }));
    globalThis.sheet = document.querySelector('dialog[open]');
    expect(sheet).toBeTruthy();
    globalThis.menu = within(sheet as HTMLElement);
    expect(menu.getByRole('button', { name: 'Combos' })).toBeTruthy();
    expect(menu.getByRole('button', { name: 'Settings' })).toBeTruthy();
    await fireEvent.click(menu.getByRole('button', { name: 'Combos' }));
    expect(onNavigate).toHaveBeenCalledWith('combos');
  });
});
