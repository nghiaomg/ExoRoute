import { pagePaths, type DashboardPage, type DashboardPageRoute, type Page } from './navigation';

/** Route classification helpers shared by the app shell. */
export function isApiKeyDetailRoute(page: Page | DashboardPageRoute): boolean {
  return page === 'api-key-detail' || page.startsWith('api-key-detail:') || page.startsWith('api-key-detail/');
}

export function dashboardPathFor(page: DashboardPageRoute): string {
  if (!isApiKeyDetailRoute(page)) return pagePaths[page as DashboardPage];
  const id = page.slice('api-key-detail:'.length) || page.slice('api-key-detail/'.length);
  return `/api-keys/${id}`;
}

export function loginPath(returnTo?: DashboardPage): string {
  return returnTo ? `${pagePaths.login}?next=${encodeURIComponent(pagePaths[returnTo])}` : pagePaths.login;
}

/** Builds the host:port label shown in the shell from header/link values. */
export function gatewayAddressFrom(hostValue: unknown, portValue: unknown): string {
  const host = typeof hostValue === 'string' && hostValue.trim() ? hostValue.trim() : typeof window !== 'undefined' ? window.location.hostname || '127.0.0.1' : '127.0.0.1';
  const port = typeof portValue === 'number' || typeof portValue === 'string' ? String(portValue) : typeof window !== 'undefined' ? window.location.port || '8686' : '8686';
  return `${host}:${port}`;
}

/** Default gateway address for the current origin. */
export function defaultGatewayAddress(): string {
  return typeof window === 'undefined' ? '127.0.0.1:8686' : `${window.location.hostname || '127.0.0.1'}:${window.location.port || '8686'}`;
}

import { applyThemePreference, setStoredThemePreference, toggledThemeId, type ThemeId, type ThemePreference } from './theme';
import { saveLocale, type Locale } from './i18n';

/** Applies a theme preference and returns the effective theme id. */
export function applyThemePreferenceAndStore(preference: ThemePreference): ThemeId {
  setStoredThemePreference(preference);
  return applyThemePreference(preference);
}

/** Next explicit theme when toggling from the current effective theme. */
export function toggledTheme(current: ThemeId): ThemeId {
  return toggledThemeId(current);
}

/** Persists locale and updates document lang/dir. Returns the locale. */
export function applyLocale(nextLocale: Locale): Locale {
  document.documentElement.lang = nextLocale;
  document.documentElement.dir = nextLocale === 'ar' ? 'rtl' : 'ltr';
  saveLocale(nextLocale);
  return nextLocale;
}
