import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('settings rebuilt from sketch', () => {
  test('page has the five sketch tab panels', () => {
    const page = source('src/features/settings/DashboardSettingsPage.tsx');
    for (const id of ['general', 'limits', 'styles', 'appearance', 'database']) {
      expect(page).toContain(`'${id}'`);
    }
    expect(page).not.toContain("id: 'resources'");
    expect(page).not.toContain("id: 'backup'");
  });

  test('appearance exposes system, classic and dark as separate themes', () => {
    const panel = source('src/features/settings/AppearancePanel.tsx');
    expect(panel).toContain('value="system"');
    expect(panel).toContain('value="light"');
    expect(panel).toContain('value="dark"');
    expect(panel).not.toContain('THEMES.map');
  });

  test('theme model has no extra selectable palettes', () => {
    const theme = source('src/lib/theme/index.ts');
    expect(theme).not.toContain('tokyo-night');
    expect(theme).not.toContain('catppuccin');
    expect(theme).not.toContain('cyber-neon');
    expect(theme).not.toContain('claude-light');
  });
});
