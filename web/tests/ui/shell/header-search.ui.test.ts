import { fireEvent, render, screen } from '../support/ui-testing-library';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardAppShell from '../../../src/components/layout/DashboardAppShell';
import type { Translate } from '../../../src/lib/format';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('header search layout', () => {
  test('renders the search input with the compact scale and accessible label', () => {
    render(DashboardAppShell, {
      props: {
        shell: { page: 'overview', locale: 'en', tr },
        actions: { onLocaleChange: () => {}, onNavigate: () => {} },
      },
    });

    const input = screen.getByRole('searchbox', { name: 'Search requests' }) as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.getAttribute('placeholder')).toBe('Search requests...');
    expect(input.getAttribute('aria-label')).toBe('Search requests');
    expect(input.type).toBe('search');
    expect(input.closest('label, .field, .search')).not.toBeNull();
  });

  test('submits the entered query through the top search handler', async () => {
    const onTopSearch = vi.fn();
    render(DashboardAppShell, {
      props: {
        shell: { page: 'overview', locale: 'en', tr },
        actions: { onLocaleChange: () => {}, onNavigate: () => {}, onTopSearch },
      },
    });

    const input = screen.getByRole('searchbox', { name: 'Search requests' }) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'failed requests' } });
    await fireEvent.keyDown(input, { key: 'Enter' });

    expect(onTopSearch).toHaveBeenCalledWith('failed requests');
  });
});
