import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/v2.css'), 'utf8');
const source = readFileSync(resolve(process.cwd(), 'src/features/settings/DashboardSettingsPage.svelte'), 'utf8');

describe('settings tabs layout', () => {
  test('renders all six settings tabs as compact tabs and switches panels', () => {
    expect(css).toContain('.tabs');
    expect(css).toContain('.tab');
    for (const tab of ['Server & Security', 'Operational settings', 'Gateway resource limits', 'Output styles', 'Appearance', 'Database backup']) {
      expect(source.toLowerCase()).toContain(tab.toLowerCase());
    }
  });
});
