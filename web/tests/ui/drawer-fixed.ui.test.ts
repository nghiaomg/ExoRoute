import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/dialog.css'), 'utf8');
const dialog = readFileSync(resolve(process.cwd(), 'src/components/ui/Dialog.tsx'), 'utf8');

describe('drawer fixed positioning', () => {
  test('open dialogs are taken out of page flow', () => {
    const rule = css.match(/dialog\.modal\[open\]\s*\{[^}]*\}/)?.[0];
    expect(rule).toBeDefined();
    expect(rule).toContain('position: fixed');
    expect(rule).toContain('inset: 0');
  });

  test('drawer uses the canonical class and stays pinned right', () => {
    expect(dialog).toContain('modal--drawer modal--drawer-overlay');
    const rule = css.match(/dialog\.modal--drawer\[open\]\s*\{[^}]*\}/)?.[0];
    expect(rule).toBeDefined();
    expect(rule).toContain('right: 0');
  });
});
