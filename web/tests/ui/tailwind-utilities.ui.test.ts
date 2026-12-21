import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const entry = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');

describe('tailwind utility pipeline', () => {
  test('the stylesheet entry loads the Tailwind utilities', () => {
    expect(entry).toMatch(/@import\s+["']\.\/styles\/tailwind\.css["']/);
  });

  test('the Tailwind theme maps dashboard design tokens', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/tailwind.css'), 'utf8');
    expect(css).toContain('@import "tailwindcss/theme.css" layer(theme);');
    expect(css).toContain('@import "tailwindcss/utilities.css" layer(utilities);');
    expect(css).toContain('--color-line: var(--rule);');
    expect(css).toContain('--color-surface: var(--surface);');
    expect(css).toContain('--radius-control:');
    expect(css).toContain('--control-height:');
  });
});
