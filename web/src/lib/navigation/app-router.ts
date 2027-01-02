import { pagePaths, type DashboardPage, type DashboardPageRoute, type Page } from './navigation';

const DETAIL_ROUTE_PREFIXES = ['api-key-detail', 'provider-detail'] as const;

export function detailRoutePrefix(page: Page | DashboardPageRoute): string | null {
  const text = String(page);
  return DETAIL_ROUTE_PREFIXES.find((prefix) => text === prefix || text.startsWith(`${prefix}:`) || text.startsWith(`${prefix}/`)) ?? null;
}

export function detailRouteId(page: Page | DashboardPageRoute, prefix: string): string {
  const text = String(page);
  return text.slice(prefix.length).replace(/^[:/]/, '');
}

export function isApiKeyDetailRoute(page: Page | DashboardPageRoute): boolean {
  return detailRoutePrefix(page) === 'api-key-detail';
}

export function isProviderDetailRoute(page: Page | DashboardPageRoute): boolean {
  return detailRoutePrefix(page) === 'provider-detail';
}

export function detailSection(page: Page | DashboardPageRoute): DashboardPage {
  const prefix = detailRoutePrefix(page);
  if (prefix === 'api-key-detail') return 'api-keys';
  if (prefix === 'provider-detail') return 'providers';
  return page as DashboardPage;
}

export function dashboardPathFor(page: DashboardPageRoute): string {
  const prefix = detailRoutePrefix(page);
  if (!prefix) return pagePaths[page as DashboardPage];
  const id = detailRouteId(page, prefix);
  const base = prefix === 'api-key-detail' ? pagePaths['api-keys'] : pagePaths.providers;
  return `${base}/${id}`;
}

// Host and port the dashboard is served from. On a domain this is the domain
// itself (no invented :8686 port), so the sidebar matches the URL in the address bar.
export function defaultGatewayAddress(): string {
  return typeof window === 'undefined' || !window.location?.host ? '127.0.0.1:8686' : window.location.host;
}

import { applyThemePreference, setStoredThemePreference, toggledThemeId, type ThemeId, type ThemePreference } from '../theme';
import { saveLocale, type Locale } from '../i18n';

export function applyThemePreferenceAndStore(preference: ThemePreference): ThemeId {
  setStoredThemePreference(preference);
  return applyThemePreference(preference);
}

export function toggledTheme(current: ThemeId): ThemeId {
  return toggledThemeId(current);
}

export function applyLocale(nextLocale: Locale): Locale {
  document.documentElement.lang = nextLocale;
  document.documentElement.dir = nextLocale === 'ar' ? 'rtl' : 'ltr';
  saveLocale(nextLocale);
  return nextLocale;
}
