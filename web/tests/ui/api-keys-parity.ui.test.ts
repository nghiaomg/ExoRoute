import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const page = readFileSync(resolve(process.cwd(), 'src/features/' + 'api' + '-keys/DashboardApiKeysPage.tsx'), 'utf8');
const css = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');

describe('api keys v2 parity', () => {
  test('list route has only the reference components', () => {
    expect(page).not.toContain('ApiKeyBreakdown');
    expect(page).not.toContain('ApiKeyInspector');
  });

  test('RPM column reads the API field', () => {
    expect(page).toContain('key.rpm');
  });

  test('text-link works on native buttons', () => {
    const rule = css.match(/\.text-link\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('border: 0');
    expect(rule).toContain('background: none');
    expect(rule).toContain('padding: 0');
  });

  test('API key list is implemented with Solid and Tailwind utilities', () => {
    expect(page).toContain('createApiKeysStore');
    expect(page).toContain('class="grid min-w-0 gap-8"');
    expect(page).toContain('key.rpm');
    expect(page).not.toContain('<style');
  });
});
