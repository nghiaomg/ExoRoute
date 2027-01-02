import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import {
  THEMES,
  THEME_STORAGE_KEY,
  themeById,
  themeScheme,
  applyTheme,
  applyThemePreference,
  getStoredThemePreference,
  resolveTheme,
  setStoredThemePreference,
  type ThemeId,
} from '../src/lib/theme';
import { themeBootstrapCatalogIds } from '../src/lib/theme/theme-bootstrap';

const expectedThemeIds: ThemeId[] = ['light', 'dark'];

test('theme catalog has only classic light and dark and matches first-paint bootstrap IDs', () => {
  assert.deepEqual(THEMES.map(({ id }) => id), expectedThemeIds);
  assert.deepEqual(themeBootstrapCatalogIds(), expectedThemeIds);
  for (const theme of THEMES) {
    assert.equal(theme.styleTag, theme.id === 'dark' ? 'Dark' : 'Classic');
    assert.equal(theme.swatches.length, 4);
    assert.match(theme.metaColor, /^#[0-9a-f]{6}$/i);
  }
});

test('system resolves to classic light or dark and explicit classic remains fixed', () => {
  assert.equal(themeScheme('light'), 'light');
  assert.equal(themeScheme('dark'), 'dark');
  assert.equal(resolveTheme('system', 'light'), 'light');
  assert.equal(resolveTheme('system', 'dark'), 'dark');
  assert.equal(resolveTheme('light', 'dark'), 'light');
  assert.equal(resolveTheme('dark', 'light'), 'dark');
});

test('storage distinguishes System from an explicit classic theme', () => {
  const values = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  };

  values.clear();
  assert.equal(getStoredThemePreference(), 'system');
  setStoredThemePreference('system');
  assert.equal(values.has(THEME_STORAGE_KEY), false);
  setStoredThemePreference('light');
  assert.equal(values.get(THEME_STORAGE_KEY), 'light');
  assert.equal(getStoredThemePreference(), 'light');
  values.set(THEME_STORAGE_KEY, 'not-a-theme');
  assert.equal(getStoredThemePreference(), 'system');
  values.clear();
});

test('applyTheme sets the requested scheme and exact browser theme color', () => {
  const dataset: Record<string, string> = {};
  const style: Record<string, string> = {};
  let metaColor = '';
  (globalThis as unknown as { document: unknown }).document = {
    documentElement: { dataset, style },
    querySelector: (selector: string) => selector === 'meta[name="theme-color"]'
      ? { setAttribute: (_attribute: string, value: string) => { metaColor = value; } }
      : null,
  };

  for (const theme of THEMES) {
    applyTheme(theme.id);
    assert.equal(dataset.theme, theme.scheme);
    assert.equal(dataset.palette, theme.id);
    assert.equal(style.colorScheme, theme.scheme);
    assert.equal(metaColor, theme.metaColor);
  }
});

test('applying System resolves to current OS scheme without persisting the resolved ID', () => {
  const values = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(), key: () => null, length: 0,
  };
  const dataset: Record<string, string> = {};
  const style: Record<string, string> = {};
  let metaColor = '';
  (globalThis as unknown as { document: unknown }).document = {
    documentElement: { dataset, style },
    querySelector: () => ({ setAttribute: (_: string, value: string) => { metaColor = value; } }),
  };

  assert.equal(applyThemePreference('system', 'dark'), 'dark');
  assert.equal(dataset.theme, 'dark');
  assert.equal(values.has(THEME_STORAGE_KEY), false);
  assert.equal(metaColor, themeById('dark').metaColor);
  setStoredThemePreference('system');
  assert.equal(applyThemePreference('system', 'light'), 'light');
  assert.equal(values.has(THEME_STORAGE_KEY), false);
});

test('first-paint bootstrap resolves System and classic without extra palettes', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const themeIds = [...html.matchAll(/const themeIds = \[([^\]]+)\]/g)][0]?.[1]
    .match(/'([^']+)'/g)?.map((id) => id.slice(1, -1));
  assert.deepEqual(themeIds, THEMES.map(({ id }) => id));
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.ok(script.includes(`localStorage.getItem('${THEME_STORAGE_KEY}')`));
  assert.ok(!script.includes('themeStyle'));
  const runtimeSource = readFileSync(new URL('../src/lib/theme/index.ts', import.meta.url), 'utf8');
  assert.ok(!runtimeSource.includes('themeStyle'));
  const runBootstrap = (savedTheme: string | null, dark: boolean) => {
    const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string>, lang: '', dir: '' };
    const meta = { content: '', setAttribute(_name: string, value: string) { this.content = value; } };
    runInNewContext(script, {
      localStorage: { getItem: (key: string) => key === THEME_STORAGE_KEY ? savedTheme : null },
      window: { matchMedia: () => ({ matches: dark }) },
      document: { documentElement: root, querySelector: () => meta },
    });
    return { root, meta };
  };

  const systemDark = runBootstrap(null, true);
  assert.equal(systemDark.root.dataset.theme, 'dark');
  assert.equal(systemDark.root.dataset.palette, 'dark');
  assert.equal(systemDark.meta.content, themeById('dark').metaColor);
  const systemLight = runBootstrap(null, false);
  assert.equal(systemLight.root.dataset.theme, 'light');
  assert.equal(systemLight.root.dataset.palette, 'light');
  assert.equal(systemLight.meta.content, themeById('light').metaColor);
  for (const theme of THEMES) {
    const explicit = runBootstrap(theme.id, !theme.scheme || theme.scheme === 'light');
    assert.equal(explicit.root.dataset.theme, theme.scheme);
    assert.equal(explicit.root.dataset.palette, theme.id);
    assert.equal(explicit.meta.content, theme.metaColor);
  }
});

test('v2 design system defines monochrome classic light and dark tokens', () => {
  const css = readFileSync(new URL('../src/styles/components.css', import.meta.url), 'utf8');
  assert.ok(css.includes('--paper: #f6f6f4'));
  assert.ok(css.includes('--surface: #ffffff'));
  assert.ok(css.includes('[data-theme="dark"]'));
  assert.ok(css.includes('--paper: #0f1115'));
  assert.ok(css.includes('--surface: #161920'));
  assert.ok(css.includes('--radius: 10px'));
  assert.ok(!css.includes('[data-accent="tokyo-night"]'));
  assert.ok(!css.includes('[data-accent="claude-dark"]'));
});
