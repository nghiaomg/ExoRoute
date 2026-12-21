import { render, screen, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import DashboardAppShell from '../../src/components/layout/DashboardAppShell.svelte';
import type { Translate } from '../../src/lib/format';
const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
function shellProps() {
  return {
    shell: { page: 'overview', tr, providerCount: 3, gatewayAddress: '127.0.0.1:8686', locale: 'en' as const },
    actions: { onLocaleChange: () => {}, onNavigate: () => {}, onRefresh: () => {}, onSignOut: () => {} },
  };
}
function sidebarNav(container: HTMLElement) {
  const nav = container.querySelector('aside nav');
  if (!(nav instanceof HTMLElement)) throw new Error('sidebar navigation not rendered');
  return within(nav);
}
const destinations = ['Overview', 'Providers', 'Combos', 'Proxies', 'Quota', 'Requests', 'Chat'];
beforeEach(() => localStorage.clear());
describe('sidebar navigation', () => {
  test('the v2 rail renders labeled destinations with the active page marked', () => {
    const { container } = render(DashboardAppShell, { props: shellProps() });
    expect(container.querySelector('.app')).not.toBeNull();
    expect(container.querySelector('.sidebar')).not.toBeNull();
    expect(container.querySelector('.topbar')).not.toBeNull();
    expect(container.querySelector('main')).not.toBeNull();
    for (const label of destinations) {
      const button = sidebarNav(container).getByRole('button', { name: label });
      expect(button.getAttribute('aria-label')).toBe(label);
    }
    expect(sidebarNav(container).getByRole('button', { name: 'Overview' }).getAttribute('aria-current')).toBe('page');
  });
  test('a stored collapsed preference does not hide the text-first rail', () => {
    localStorage.setItem('exoroute.sidebar-collapsed', 'true');
    const { container } = render(DashboardAppShell, { props: shellProps() });
    expect(sidebarNav(container).getByRole('button', { name: 'Overview' })).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Search requests' })).toBeTruthy();
  });
});
