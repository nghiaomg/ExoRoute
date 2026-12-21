import { pagePaths, type DashboardPage, type DashboardPageRoute, type Page } from './navigation';

const DETAIL_ROUTE_PREFIXES = ['api-key-detail', 'provider-detail'] as const;

export function detailRoutePrefix(page: Page | DashboardPageRoute): string | null {
  const text = String(page);
  return DETAIL_ROUTE_PREFIXES.find((prefix) => text === prefix || text.startsWith(`${prefix}:`) || text.startsWith(`${prefix}/`)) ?? null;
}

export function detailRouteId(page: Page | DashboardPageRoute, prefix: string): string {
  const text = String(page);
  return text.slice(prefix.length).replace(/^[:\/]/, '');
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
  const base = prefix === 'api-key-detail' ? '/api-keys' : '/providers';
  return `${base}/${id}`;
}

export function loginPath(returnTo?: DashboardPage): string {
  return returnTo ? `${pagePaths.login}?next=${encodeURIComponent(pagePaths[returnTo])}` : pagePaths.login;
}

export function gatewayAddressFrom(hostValue: unknown, portValue: unknown): string {
  const host = typeof hostValue === 'string' && hostValue.trim() ? hostValue.trim() : typeof window !== 'undefined' ? window.location.hostname || '127.0.0.1' : '127.0.0.1';
  const port = typeof portValue === 'number' || typeof portValue === 'string' ? String(portValue) : typeof window !== 'undefined' ? window.location.port || '8686' : '8686';
  return `${host}:${port}`;
}

export function defaultGatewayAddress(): string {
  return typeof window === 'undefined' ? '127.0.0.1:8686' : `${window.location.hostname || '127.0.0.1'}:${window.location.port || '8686'}`;
}

import { applyThemePreference, setStoredThemePreference, toggledThemeId, type ThemeId, type ThemePreference } from './theme';
import { saveLocale, type Locale } from './i18n';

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
