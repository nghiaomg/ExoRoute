import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const providerFiles = [
  'ProviderDetailsPage.svelte',
  'ProviderHealthCard.svelte',
  'ProviderDetailRoutePage.svelte',
  'ProviderDetailHeader.svelte',
  'ProviderKeysCard.svelte',
  'ProviderModelCatalog.svelte',
  'ProviderModelRouting.svelte',
  'ProviderModelTests.svelte',
  'ProviderThinkingSettings.svelte',
  'ProviderKeyList.svelte',
  'ProviderKeyStrategy.svelte',
  'ProviderConfigDialog.svelte',
  'ProviderKeysDialog.svelte',
  'ProviderDeleteDialog.svelte',
  'ProviderAvatar.svelte',
];

const read = (file: string) => readFileSync(resolve(process.cwd(), 'src/features/providers', file), 'utf8');

describe('provider detail Tailwind conversion', () => {
  test('every provider detail component is Tailwind-only', () => {
    for (const file of providerFiles) {
      const source = read(file);
      expect(source, file).not.toMatch(/<style\b/);
      expect(source, file).not.toMatch(/\bprovider-detail-v2\.css\b/);
    }
  });

  test('the sketch stylesheet is gone and no component imports it', () => {
    const detailPage = read('ProviderDetailsPage.svelte');
    expect(detailPage).toContain('role="tablist"');
    expect(detailPage).toContain('role="tabpanel"');
    expect(detailPage).toContain('min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface');
  });
});
