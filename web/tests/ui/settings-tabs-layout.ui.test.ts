import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');
const source = readFileSync(resolve(process.cwd(), 'src/features/settings/DashboardSettingsPage.tsx'), 'utf8');

describe('settings tabs layout', () => {
  test('renders the five sketch settings tabs as compact tabs', () => {
    expect(css).toContain('.tabs');
    expect(css).toContain('.tab');
    for (const tab of ['General', 'Resource limits', 'Output styles', 'Appearance', 'Database']) {
      expect(source.toLowerCase()).toContain(tab.toLowerCase());
    }
  });
});
