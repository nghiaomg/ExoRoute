import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/v2.css'), 'utf8');
const scope = readFileSync(resolve(process.cwd(), 'src/features/api-keys/ApiKeyScopeFields.svelte'), 'utf8');
const page = readFileSync(resolve(process.cwd(), 'src/features/api-keys/DashboardApiKeysPage.svelte'), 'utf8');

describe('API key modal layout', () => {
  test('dialog uses dvh viewport margin and flex column', () => {
    expect(css).toContain('max-height: calc(100dvh - 48px)');
    expect(css).toMatch(/\.modal-body\s*\{[^}]*display:\s*grid;/s);
    expect(css).toContain('padding: 14px');
  });

  test('modal header alignment and spacing', () => {
    const rule = css.match(/\.modal-head\s*\{[^}]*\}/)?.[0];
    expect(rule).toBeDefined();
    expect(rule).toContain('display: flex');
    expect(rule).toContain('align-items: flex-start');
    expect(rule).toContain('justify-content: space-between');
    expect(rule).toContain('gap: 16px');
  });

  test('footer divider styling', () => {
    const rule = css.match(/\.modal-actions\s*\{[^}]*\}/)?.[0];
    expect(rule).toBeDefined();
    expect(rule).toContain('margin-top: 12px');
    expect(rule).toContain('padding-top: 10px');
    expect(rule).toContain('border-top: 1px solid var(--rule)');
    expect(rule).toContain('display: flex');
    expect(rule).toContain('justify-content: flex-end');
    expect(rule).toContain('gap: 8px');
  });

  test('budget cap placeholder and tabular nums', () => {
    expect(scope).toContain('placeholder={budgetPlaceholder}');
    expect(scope).toContain('tabular-nums');
  });

  test('budget and expiry use the shared 2-column field grid', () => {
    expect(scope).toContain('scope-quota-grid');
    expect(css).toContain('.field-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));');
  });

  test('checkbox guard preserved', () => {
    expect(css).toContain('.modal-form input[type="checkbox"]');
  });

  test('no important overrides introduced in modal path', () => {
    const modalRules = css.slice(css.indexOf('dialog.modal {'), css.indexOf('.modal-close {'));
    expect(modalRules).not.toContain('!important');
  });

  test('edit dialog uses native drawer with fixed footer', () => {
    expect(page).toContain('class="modal modal--drawer"');
    expect(css).toMatch(/dialog\.modal--drawer\.edit-key-dialog[^}]*overflow-y:\s*auto;/s);
    expect(css).toMatch(/dialog\.modal--drawer\.edit-key-dialog[^}]*max-height:\s*calc\(100dvh - 32px\);/s);
    expect(css).toMatch(/\.edit-key-footer[^}]*flex:\s*0 0 auto;/s);
    expect(page).not.toContain('overflow-visible!');
  });
});
