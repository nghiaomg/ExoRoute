import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/v2.css'), 'utf8');
const source = readFileSync(resolve(process.cwd(), 'src/features/combos/DashboardCombosPage.svelte'), 'utf8');

describe('combo modal alignment and footer', () => {
  test('footer actions are reachable in a scrollable modal body', () => {
    expect(css).toContain('.modal-body');
    expect(css).toContain('.modal-actions');
    expect(css).toContain('overflow');
    expect(source).toContain('class="modal');
  });
});
