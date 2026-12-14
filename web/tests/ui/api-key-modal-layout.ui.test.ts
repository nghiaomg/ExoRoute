import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const css = readFileSync(
  resolve(process.cwd(), 'src/styles/modals-and-quota.css'),
  'utf8',
);
const scope = readFileSync(
  resolve(process.cwd(), 'src/features/api-keys/ApiKeyScopeFields.svelte'),
  'utf8',
);
const page = readFileSync(
  resolve(process.cwd(), 'src/features/api-keys/DashboardApiKeysPage.svelte'),
  'utf8',
);

describe('API key modal layout (M77)', () => {
  test('modal card uses dvh viewport margin and flex column', () => {
    expect(css).toContain('max-height: calc(100dvh - 48px)');
    expect(css).toMatch(/\.modal-card\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s);
    expect(css).toContain('padding: 20px');
  });

  test('modal header alignment and spacing', () => {
    const rule = css.match(/\.modal-header\s*\{[^}]*\}/)?.[0];
    expect(rule).toBeDefined();
    expect(rule).toContain('display: flex');
    expect(rule).toContain('align-items: center');
    expect(rule).toContain('justify-content: space-between');
    expect(rule).toContain('gap: 12px');
    expect(rule).toContain('margin-bottom: 12px');
  });

  test('footer divider styling', () => {
    const rule = css.match(/\.modal-actions\s*\{[^}]*\}/)?.[0];
    expect(rule).toBeDefined();
    expect(rule).toContain('margin-top: 16px');
    expect(rule).toContain('padding-top: 14px');
    expect(rule).toContain('border-top: 1px solid var(--line)');
    expect(rule).toContain('display: flex');
    expect(rule).toContain('justify-content: flex-end');
    expect(rule).toContain('gap: 8px');
  });

  test('budget cap placeholder and tabular nums', () => {
    expect(scope).toContain('placeholder={budgetPlaceholder}');
    expect(scope).toContain('tabular-nums');
  });

  test('budget and expiry use 2-column grid on desktop', () => {
    expect(scope).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(scope).toContain('gap: 12px');
    expect(scope).toMatch(/@media\s*\(\s*min-width:\s*640px\s*\)/);
  });

  test('M41 checkbox guard preserved', () => {
    expect(css).toContain('.modal-form input[type="checkbox"],');
    expect(css).not.toMatch(/\.modal-form input,\s*\.modal-form select/);
  });

  test('no important overrides introduced in modal card path', () => {
    expect(css).not.toContain('!important');
  });

  test('edit dialog pins footer: card is single scroll owner, footer fixed', () => {
    // Regression guard for the clipped Save row: the old build layered
    // overflow-visible! + a second max-height on the form, so the footer was
    // cut off. Normalized model: the card is the single scroll owner with a
    // stable gutter; fields must not form a second padded scroll layer.
    expect(page).toContain('class="edit-key-dialog"');
    expect(page).toContain('edit-key-footer');
    expect(css).toMatch(/\.modal-card\.edit-key-dialog[^}]*overflow-y:\s*auto;/s);
    expect(css).toMatch(/\.modal-card\.edit-key-dialog[^}]*max-height:\s*calc\(100dvh - 32px\);/s);
    expect(page).not.toMatch(/\.edit-key-fields[^}]*overflow-y:\s*auto;/s);
    expect(css).toMatch(/\.edit-key-footer[^}]*flex:\s*0 0 auto;/s);
    expect(page).not.toContain('overflow-visible!');
    expect(page).not.toContain('[grid-template-rows:auto_minmax(0,1fr)_auto]!');
  });
});
