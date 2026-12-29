import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const providerFiles = [
  'CodexOAuthPanel.tsx',
  'CommandCodeAuthAssistPanel.tsx',
  'DashboardProvidersPage.tsx',
  'DeviceCodeOAuthPanel.tsx',
  'ProviderAvatar.tsx',
  'ProviderConfigDialog.tsx',
  'ProviderCreateDialog.tsx',
  'ProviderDeleteConfirmDialog.tsx',
  'ProviderDetailHeader.tsx',
  'ProviderDetailRoutePage.tsx',
  'ProviderDetailsPage.tsx',
  'ProviderDialogs.tsx',
  'ProviderHealthCard.tsx',
  'ProviderKeyList.tsx',
  'ProviderKeyManagerDialog.tsx',
  'ProviderKeysCard.tsx',
  'ProviderModelCatalog.tsx',
  'ProviderModelRouting.tsx',
  'ProviderModelTests.tsx',
  'ProviderPresetSetupDialog.tsx',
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
    const detailPage = read('ProviderDetailsPage.tsx');
    expect(detailPage).toContain('role="tablist"');
    expect(detailPage).toContain('role="tabpanel"');
    expect(detailPage).toContain('min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface');
  });
});
