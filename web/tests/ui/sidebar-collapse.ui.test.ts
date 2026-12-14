import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import DashboardAppShell from '../../src/components/layout/DashboardAppShell.svelte';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

function shellProps() {
  return {
    shell: { page: 'overview', tr, providerCount: 3, gatewayAddress: '127.0.0.1:8686', locale: 'en' as const },
    actions: { onLocaleChange: () => {}, onNavigate: () => {}, onRefresh: () => {}, onSignOut: () => {} },
  };
}

/** Scopes queries to the desktop rail: the mobile tab bar reuses the same labels in jsdom. */
function sidebarNav(container: HTMLElement) {
  const nav = container.querySelector('aside nav');
  if (!(nav instanceof HTMLElement)) {
    throw new Error('sidebar navigation not rendered');
  }
  return within(nav);
}

const destinations = [
  'Overview',
  'Providers',
  'Combos',
  'Quota',
  'API keys',
  'Requests',
  'Chat',
  'Docs',
];

beforeEach(() => {
  localStorage.clear();
});

describe('sidebar collapse', () => {
  test('the toggle collapses the rail, persists the preference, and labels icon-only destinations', async () => {
    const { container } = render(DashboardAppShell, { props: shellProps() });

    expect(container.querySelector('.dashboard-app')?.classList.contains('sidebar-collapsed')).toBe(false);
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeTruthy();

    await fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));

    expect(container.querySelector('.dashboard-app')?.classList.contains('sidebar-collapsed')).toBe(true);
    expect(container.querySelector('aside')?.classList.contains('collapsed')).toBe(true);
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Collapse sidebar' })).toBeNull();
    expect(localStorage.getItem('exoroute.sidebar-collapsed')).toBe('true');

    for (const label of destinations) {
      const button = sidebarNav(container).getByRole('button', { name: label });
      expect(button.getAttribute('aria-label')).toBe(label);
    }
  });

  test('a stored collapsed preference starts collapsed and can expand again', async () => {
    localStorage.setItem('exoroute.sidebar-collapsed', 'true');
    const { container } = render(DashboardAppShell, { props: shellProps() });

    expect(container.querySelector('.dashboard-app')?.classList.contains('sidebar-collapsed')).toBe(true);
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeTruthy();

    await fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));

    expect(container.querySelector('.dashboard-app')?.classList.contains('sidebar-collapsed')).toBe(false);
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeTruthy();
    expect(localStorage.getItem('exoroute.sidebar-collapsed')).toBe('false');
  });
});
