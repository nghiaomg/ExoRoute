

import { storageGet, storageRemove, storageSet } from './storage';

export type ThemeScheme = 'light' | 'dark';

export interface ThemeDefinition {
  id: ThemeId;
  scheme: ThemeScheme;
  
  name: string;
  
  styleTag: string;
  
  descriptionKey: string;
  
  metaColor: string;
  
  swatches: readonly [string, string, string, string];
  
  previewRadius: string;
  
  previewAccentContrast: string;
  
  toggleId?: ThemeId;
}

export type ThemePreference = ThemeId | 'system';

export type ThemeId = 'light' | 'dark';

export const THEMES: readonly ThemeDefinition[] = [
  {
    id: 'light',
    scheme: 'light',
    name: 'Classic',
    styleTag: 'Classic',
    descriptionKey: 'The classic light dashboard.',
    metaColor: '#f6f7fb',
    swatches: ['#f6f7fb', '#ffffff', '#15171a', '#15171a'],
    previewRadius: '8px',
    previewAccentContrast: '#111827',
  },
  {
    id: 'dark',
    scheme: 'dark',
    name: 'Dark',
    styleTag: 'Classic',
    descriptionKey: 'The classic dark dashboard.',
    metaColor: '#0f1115',
    swatches: ['#0f1115', '#161920', '#eceef2', '#eceef2'],
    previewRadius: '8px',
    previewAccentContrast: '#0f1115',
  },
];

const THEME_BY_ID = new Map(THEMES.map((theme) => [theme.id, theme]));

export function themeById(id: ThemeId): ThemeDefinition {
  const theme = THEME_BY_ID.get(id);

  if (!theme) throw new Error(`Unknown theme id: ${id}`);
  return theme;
}

export function toggledThemeId(current: ThemeId): ThemeId {
  const declared = themeById(current).toggleId;
  if (declared) return declared;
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

  }
  return 'system';
}

export function resolveTheme(
  preference: ThemePreference,
  systemScheme: ThemeScheme = currentSystemScheme(),
): ThemeId {
  return preference === 'system' ? systemThemeId(systemScheme) : preference;
}

export function getStoredTheme(): ThemeId {
  return resolveTheme(getStoredThemePreference());
}

export function setStoredThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') storageRemove(THEME_STORAGE_KEY);
    else storageSet(THEME_STORAGE_KEY, preference);
  } catch {

  }
}

export function applyTheme(id: ThemeId): void {
  const theme = themeById(id);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.theme = theme.scheme;
    root.dataset.palette = theme.id;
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
