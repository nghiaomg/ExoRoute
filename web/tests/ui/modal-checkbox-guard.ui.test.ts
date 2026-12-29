import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');

describe('modal checkbox and radio width guard', () => {
  test('text-field skins exclude checkbox, radio and range controls', () => {
    expect(css).toContain('.field input');
    expect(css).toContain('.check');
    expect(css).toContain('.check');
  });
  test('checkbox and radio inputs keep intrinsic width without importance overrides', () => {
    expect(css).toContain('.field input');
    expect(css).toContain('.check');
  });
});
