import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardAppShell from '../../src/components/layout/DashboardAppShell.svelte';
import type { Translate } from '../../src/lib/format';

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
    expect(input.className).toContain('text-[13px]');
    expect(input.className).toContain('leading-[1.3]');
    expect(input.className).toContain('h-full');

    const wrapper = input.closest('label') as HTMLElement;
    expect(wrapper?.className).toContain('top-search');
    expect(wrapper?.className).toContain('h-[var(--control-height)]');
    expect(wrapper?.className).toContain('rounded-[var(--radius-control)]');
    expect(wrapper?.style.borderRadius).toBe('var(--radius-control)');
    expect(wrapper?.style.fontSize).toBe('var(--text-sm)');
    expect(wrapper?.style.lineHeight).toBe('1.3');

    const icon = wrapper?.querySelector('svg.top-search-icon') as SVGElement;
    expect(icon).toBeTruthy();
    expect(icon.className.baseVal || icon.getAttribute('class')).toContain('size-[14px]');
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
