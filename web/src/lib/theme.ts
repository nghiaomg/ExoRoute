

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

export type ThemeId =
  | 'light'
  | 'dark'
  | 'tokyo-night'
  | 'catppuccin'
  | 'linear'
  | 'cyber-neon'
  | 'minimal-light'
  | 'claude-light'
  | 'claude-dark';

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
    descriptionKey: 'Near-black dark with electric blue primary and violet accents.',
    metaColor: '#050505',
    swatches: ['#050505', '#0d0d0d', '#1677ff', '#f5f5f5'],
    previewRadius: '10px',
    previewAccentContrast: '#111827',
  },
  {
    id: 'tokyo-night',
    scheme: 'dark',
    name: 'Tokyo Night',
    styleTag: 'IDE Terminal',
    descriptionKey: 'Cool Tokyo-night blues for long developer sessions.',
    metaColor: '#181818',
    swatches: ['#181818', '#181818', '#7aa2f7', '#c0caf5'],
    previewRadius: '6px',
    previewAccentContrast: '#0b1220',
  },
  {
    id: 'catppuccin',
    scheme: 'dark',
    name: 'Catppuccin Mocha',
    styleTag: 'Cozy Pastels',
    descriptionKey: 'Soft dark pastels that stay easy on the eyes.',
    metaColor: '#181818',
    swatches: ['#181818', '#181818', '#89b4fa', '#cdd6f4'],
    previewRadius: '10px',
    previewAccentContrast: '#11111b',
  },
  {
    id: 'linear',
    scheme: 'dark',
    name: 'Linear',
    styleTag: 'Precision SaaS',
    descriptionKey: 'Quiet greys with a single indigo accent.',
    metaColor: '#181818',
    swatches: ['#181818', '#181818', '#5e6ad2', '#e5e5e5'],
    previewRadius: '6px',
    previewAccentContrast: '#ffffff',
  },
  {
    id: 'cyber-neon',
    scheme: 'dark',
    name: 'Cyber Neon',
    styleTag: 'Cyberpunk HUD',
    descriptionKey: 'High-energy neon glow on deep space black.',
    metaColor: '#181818',
    swatches: ['#181818', '#181818', '#00f5d5', '#e0e0ff'],
    previewRadius: '3px',
    previewAccentContrast: '#052019',
  },
  {
    id: 'minimal-light',
    scheme: 'light',
    name: 'Minimal Light',
    styleTag: 'Swiss Minimal',
    descriptionKey: 'A clean light theme for bright rooms and screenshots.',
    metaColor: '#f8fafc',
    swatches: ['#f8fafc', '#ffffff', '#3b82f6', '#0f172a'],
    previewRadius: '8px',
    previewAccentContrast: '#0f172a',
  },
  {
    toggleId: 'claude-dark',
    id: 'claude-light',
    scheme: 'light',
    name: 'Claude Light',
    styleTag: 'Warm Editorial',
    descriptionKey: 'Warm cream canvas, serif reading text, and a coral accent.',
    metaColor: '#faf9f5',
    swatches: ['#faf9f5', '#ffffff', '#b85c38', '#141413'],
    previewRadius: '12px',
    previewAccentContrast: '#ffffff',
  },
  {
    toggleId: 'claude-light',
    id: 'claude-dark',
    scheme: 'dark',
    name: 'Claude Dark',
    styleTag: 'Warm Editorial',
    descriptionKey: 'Warm-black canvas with a coral accent and serif reading text.',
    metaColor: '#181715',
    swatches: ['#181715', '#252320', '#d97757', '#faf9f5'],
    previewRadius: '12px',
    previewAccentContrast: '#181715',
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
