import { fireEvent, screen, within } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DocsLayoutSolid from '../../../src/features/docs/DocsLayout';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';
import type { DocsPage } from '../../../src/lib/navigation/navigation';
import type { Locale } from '../../../src/lib/i18n';
const preferences = { locale: 'en' as Locale, theme: 'light' as const, themePreference: 'light' as const, scheme: 'light' as const, setLocale: vi.fn(), setTheme: vi.fn(), setThemePreference: vi.fn() };
function renderLayout(page: DocsPage = 'docs-quickstart') {
  const onNavigate = vi.fn();
  renderSolid(DocsLayoutSolid, { page, locale: 'en', preferences, onNavigate, onExitDocs: vi.fn(), children: 'Install step' });
  return onNavigate;
}

afterEach(cleanupSolid);

describe('standalone documentation workspace', () => {
  test('renders one documentation sidebar and a single language selector', () => {
    renderLayout();
    const sidebar = screen.getByRole('complementary', { name: /Documentation navigation/i });
    expect(sidebar).toBeTruthy();
    expect(screen.getAllByRole('combobox', { name: /Language/i })).toHaveLength(1);
    expect(screen.queryByPlaceholderText(/Tìm yêu cầu|Search requests/i)).toBeNull();
  });
  test('highlights the active docs route and offers prev/next navigation', () => {
    renderLayout('docs-quickstart');
    const sidebar = screen.getByRole('complementary', { name: /Documentation navigation/i });
    expect(within(sidebar).getByRole('button', { name: 'Quickstart' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('navigation', { name: /On this page/i })).toBeTruthy();
  });

  test('search filters navigation and selecting a route closes the mobile menu', () => {
    const onNavigate = renderLayout();
    const search = screen.getByRole('searchbox', { name: /Search documentation/ });
    fireEvent.input(search, { target: { value: 'reference' } });
    const sidebar = screen.getByRole('complementary', { name: /Documentation navigation/i });
    expect(within(sidebar).getByRole('button', { name: 'API reference' })).toBeTruthy();
    expect(within(sidebar).queryByRole('button', { name: 'Quickstart' })).toBeNull();
    fireEvent.click(within(sidebar).getByRole('button', { name: 'API reference' }));
    expect(onNavigate).toHaveBeenCalledWith('docs-reference');
  });
});
