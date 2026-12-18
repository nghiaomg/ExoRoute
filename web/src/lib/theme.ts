/**
 * Theme catalog and application.
 *
 * A theme id is persisted in localStorage under `exoroute.theme`. Rendering
 * is driven by the `data-theme` attribute on <html> ('light' | 'dark'),
 * which holds the base scheme so every scheme-scoped stylesheet keeps
 * applying. Classic light and dark share their id with their scheme;
 * `system` is a preference that resolves to the matching classic theme.
 */

import { storageGet, storageRemove, storageSet } from './storage';

export type ThemeScheme = 'light' | 'dark';

export interface ThemeDefinition {
  id: ThemeId;
  scheme: ThemeScheme;
  /** Proper noun shown in the Appearance panel; never translated. */
  name: string;
  /** Design system style archetype name. */
  styleTag: string;
  /** i18n key of the one-line description shown under the name. */
  descriptionKey: string;
  /** Browser UI color reported through the theme-color meta tag. */
  metaColor: string;
  /** Preview swatches: canvas, surface, accent, text. */
  swatches: readonly [string, string, string, string];
  /** Mini-preview radius; mirrors --radius-md from styles/theme-styles.css. */
  previewRadius: string;
  /** Mini-preview accent-button text color; mirrors --accent-contrast. */
  previewAccentContrast: string;
}

export type ThemePreference = ThemeId | 'system';

export type ThemeId = 'light' | 'dark';

export const THEMES: readonly ThemeDefinition[] = [
  {
    id: 'light',
    scheme: 'light',
    name: 'Classic Light',
    styleTag: 'Classic',
    descriptionKey: 'The default light dashboard with warm orange accents.',
    metaColor: '#f6f7fb',
    swatches: ['#f6f7fb', '#ffffff', '#f97316', '#222538'],
    previewRadius: '8px',
    previewAccentContrast: '#111827',
  },
  {
    id: 'dark',
    scheme: 'dark',
    name: 'Classic Dark',
    styleTag: 'Minimal',
    descriptionKey: 'Flat minimal dark on one #181818 plane with the signature orange accent.',
    metaColor: '#181818',
    swatches: ['#181818', '#181818', '#f97316', '#f0f2f8'],
    previewRadius: '10px',
    previewAccentContrast: '#111827',
  },
];

const THEME_BY_ID = new Map(THEMES.map((theme) => [theme.id, theme]));

export function themeById(id: ThemeId): ThemeDefinition {
  const theme = THEME_BY_ID.get(id);
  // Only reachable through a programming error: every caller passes an id
  // from this catalog or getStoredTheme, both of which validate it.
  if (!theme) throw new Error(`Unknown theme id: ${id}`);
  return theme;
}

/** Next explicit theme for the quick toggle: light and dark toggle within the classic pair. */
export function toggledThemeId(current: ThemeId): ThemeId {
  return themeScheme(current) === 'light' ? 'dark' : 'light';
}

export function themeScheme(id: ThemeId): ThemeScheme {
  return themeById(id).scheme;
}

export const THEME_STORAGE_KEY = 'exoroute.theme';

export function isThemeId(value: string | null): value is ThemeId {
  return value !== null && THEME_BY_ID.has(value as ThemeId);
}

export function isThemePreference(value: string | null): value is ThemePreference {
  return value === 'system' || isThemeId(value);
}

function systemThemeId(systemScheme: ThemeScheme): ThemeId {
  return systemScheme === 'dark' ? 'dark' : 'light';
}

export function currentSystemScheme(): ThemeScheme {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function getStoredThemePreference(): ThemePreference {
  try {
    const saved = storageGet(THEME_STORAGE_KEY);
    if (isThemePreference(saved)) return saved;
  } catch {
    // Storage may be unavailable; use the live system preference instead.
  }
  return 'system';
}

export function resolveTheme(
  preference: ThemePreference,
  systemScheme: ThemeScheme = currentSystemScheme(),
): ThemeId {
  return preference === 'system' ? systemThemeId(systemScheme) : preference;
}

/**
 * Compatibility helper for callers that only need the effective visual theme.
 * Unlike applyTheme(), this never persists the system-derived resolution.
 */
export function getStoredTheme(): ThemeId {
  return resolveTheme(getStoredThemePreference());
}

export function setStoredThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') storageRemove(THEME_STORAGE_KEY);
    else storageSet(THEME_STORAGE_KEY, preference);
  } catch {
    // The selected theme still applies for this page if storage is unavailable.
  }
}

export function applyTheme(id: ThemeId): void {
  const theme = themeById(id);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.theme = theme.scheme;
    root.style.colorScheme = theme.scheme;
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', theme.metaColor);
    }
  }
}

export function applyThemePreference(preference: ThemePreference, systemScheme?: ThemeScheme): ThemeId {
  const resolved = resolveTheme(preference, systemScheme);
  applyTheme(resolved);
  return resolved;
}
