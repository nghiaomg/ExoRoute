import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const read = (file: string) => readFileSync(resolve(process.cwd(), 'src/features/api-keys', file), 'utf8');

describe('API key detail Tailwind conversion', () => {
  test('the detail page carries no component stylesheet or style block', () => {
    const page = read('ApiKeyDetailPage.svelte');
    expect(page).not.toMatch(/<style\b/);
    expect(page).not.toMatch(/api-key-detail-v2\.css/);
  });

  test('the detail page keeps its semantic structure', () => {
    const page = read('ApiKeyDetailPage.svelte');
    expect(page).toContain('aria-labelledby="api-key-detail-title"');
    expect(page).toContain('aria-labelledby="detail-scope-title"');
    expect(page).toContain('aria-labelledby="detail-limits-title"');
    expect(page).toContain('role="alert"');
    expect(page).toContain('min-[1001px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]');
  });
});
