import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8')
  + readFileSync(resolve(process.cwd(), 'src/styles/buttons.css'), 'utf8');
const source = readFileSync(resolve(process.cwd(), 'src/features/combos/ComboEditorDialog.tsx'), 'utf8');
const button = readFileSync(resolve(process.cwd(), 'src/components/ui/Button.tsx'), 'utf8');
const dialogSource = readFileSync(resolve(process.cwd(), 'src/components/ui/Dialog.tsx'), 'utf8');

describe('combo modal alignment and footer', () => {
  test('footer actions are reachable in a scrollable modal body', () => {
    expect(css).toContain('.modal-body');
    expect(css).toContain('.modal-actions');
    expect(css).toContain('overflow');
    expect(source).toContain('class="modal');
    expect(source).toContain('overflow-y-auto');
    expect(source).toContain('modal-actions');
  });
});

const theme = readFileSync(resolve(process.cwd(), 'src/styles/tailwind.css'), 'utf8');

describe('dashboard CSS contracts', () => {
  test('the nav breakpoint used by shell and page classes is defined', () => {
    expect(theme).toContain('--breakpoint-nav:');
  });

  test('Solid shared button exposes the shared compact class contract', () => {
    expect(button).toContain('shared-button');
    expect(button).toContain('button-size-${props.size}');
    expect(button).toContain("export type ButtonSize = 'default' | 'compact' | 'small'");
  });
});


describe('combo dialog CSS remainder', () => {
  test('drawer structure is rendered by the Solid dialog', () => {
    for (const rule of ['modal--drawer', 'drawer-header', 'drawer-body']) {
      expect(dialogSource).toContain(rule);
    }
  });

  test('default button styling is defined in Tailwind markup', () => {
    expect(button).toContain('button-size-${props.size}');
    expect(button).toContain("size: ButtonSize");
  });

  test('inline icons have a base size rule', () => {
    expect(css).toContain('.icon {');
  });
});

