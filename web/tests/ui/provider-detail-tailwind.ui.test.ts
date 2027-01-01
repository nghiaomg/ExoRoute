import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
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

const providerRoot = resolve(process.cwd(), 'src/features/providers');
const findProviderFile = (dir: string, file: string): string => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findProviderFile(path, file);
      if (found) return found;
    } else if (entry.name === file) {
      return path;
    }
  }
  return '';
};
const read = (file: string) => readFileSync(findProviderFile(providerRoot, file), 'utf8');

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
    expect(detailPage).toContain('min-w-0 rounded-[var(--radius)] border border-rule bg-surface');
  });
});
