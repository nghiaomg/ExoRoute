import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('settings v2 fidelity', () => {
  test('the settings feature uses Tailwind utilities instead of a feature stylesheet', () => {
    expect(existsSync(resolve(process.cwd(), 'src/features/settings/settings-v2.css'))).toBe(false);
    const page = source('src/features/settings/DashboardSettingsPage.svelte');
    expect(page).not.toContain('settings-v2.css');
    expect(page).toContain('grid gap-[18px]');
    for (const panel of ['OperationalSettingsPanel', 'AppearancePanel', 'DatabaseBackupPanel', 'OutputStylesPanel']) {
      const text = source(`src/features/settings/${panel}.svelte`);
      expect(text).not.toMatch(/settings-(shell|panel|card)/);
      expect(text).toMatch(/class="[^"]*(grid|flex)/);
    }
  });

  test('page uses the five sketch tab panels', () => {
    const page = source('src/features/settings/DashboardSettingsPage.svelte');
    expect(page).toContain("'general'");
    expect(page).toContain("'limits'");
    expect(page).toContain("'styles'");
    expect(page).toContain("'appearance'");
    expect(page).toContain("'database'");
    expect(page).not.toContain("'server'");
    expect(page).not.toContain("'backup'");
  });
});
