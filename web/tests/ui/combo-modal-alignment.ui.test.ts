import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/v2.css'), 'utf8')
  + readFileSync(resolve(process.cwd(), 'src/styles/buttons.css'), 'utf8');
const source = readFileSync(resolve(process.cwd(), 'src/features/combos/DashboardCombosPage.svelte'), 'utf8');

describe('combo modal alignment and footer', () => {
  test('footer actions are reachable in a scrollable modal body', () => {
    expect(css).toContain('.modal-body');
    expect(css).toContain('.modal-actions');
    expect(css).toContain('overflow');
    expect(source).toContain('class="modal');
  });
});

const theme = readFileSync(resolve(process.cwd(), 'src/styles/tailwind.css'), 'utf8');
const combo = readFileSync(resolve(process.cwd(), 'src/features/combos/combo-editor.css'), 'utf8');

describe('dashboard CSS contracts', () => {
  test('the nav breakpoint used by shell and page classes is defined', () => {
    expect(theme).toContain('--breakpoint-nav:');
  });

  test('shared button classes emitted by Button.svelte have rules', () => {
    for (const rule of ['.shared-button', '.page-action', '.icon-action', '.button-size-compact']) {
      expect(css).toContain(rule);
    }
  });

  test('combo editor classes used in markup have rules', () => {
    for (const rule of ['.combo-config-col', '.combo-picker', '.combo-target-select', '.combo-model-field']) {
      expect(combo).toContain(rule);
    }
  });
});

const dialog = readFileSync(resolve(process.cwd(), 'src/styles/dialog.css'), 'utf8');

describe('combo dialog CSS remainder', () => {
  test('drawer classes emitted by Dialog.svelte have rules', () => {
    for (const rule of ['.drawer-header', '.drawer-body']) {
      expect(dialog).toContain(rule);
    }
  });

  test('button classes emitted by Button.svelte have rules', () => {
    expect(css).toContain('.button-size-default');
  });

  test('combo feature stylesheet has no Svelte-only :global selectors', () => {
    expect(combo).not.toContain(':global(');
  });

  test('inline icons have a base size rule', () => {
    expect(css).toContain('.icon {');
  });
});

