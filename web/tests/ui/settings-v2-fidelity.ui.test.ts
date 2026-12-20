import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('settings v2 fidelity', () => {
  test('feature CSS covers the sketch form and card states', () => {
    const css = source('src/features/settings/settings-v2.css');
    expect(css).toContain('.field-error[hidden] { display: none; }');
    expect(css).toContain('.cors-item {');
    expect(css).toContain('.cors-add {');
    expect(css).toContain('.style-levels .seg.is-disabled');
    expect(css).toContain('.swatch-btn:hover');
    expect(css).toContain('.preview-list {');
    expect(css).toContain('html[data-density="compact"] .settings-card');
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
