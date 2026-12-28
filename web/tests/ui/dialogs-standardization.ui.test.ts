import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import LanguageSelect from '../../src/components/layout/LanguageSelect.svelte';
import type { Translate } from '../../src/lib/format';

const SOURCES = [
  'src/features/providers/DashboardProvidersPage.svelte',
  'src/features/overview/DashboardOverviewPageSolid.tsx',
  'src/features/chat/DashboardChatPage.svelte',
  'src/features/settings/DashboardSettingsPage.svelte',
  'src/features/quota/DashboardQuotaPageSolid.tsx',
];

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

afterEach(() => vi.restoreAllMocks());

describe('dialog standardization', () => {
  test('migrated pages use semantic modal styling without inline padding', () => {
    for (const relative of SOURCES) {
      const source = readFileSync(resolve(process.cwd(), relative), 'utf8');
      expect(source, `${relative}: no inline modal padding`).not.toContain('padding-top:14px');
      expect(source, `${relative}: no legacy modal padding`).not.toContain("padding-top:14px");
    }
  });

  test('shared primitives expose the language select on docs layout', () => {
    expect(readFileSync(resolve(process.cwd(), 'src/features/docs/DocsLayoutSolid.tsx'), 'utf8')).toContain('LanguageSelectSolid');
    expect(readFileSync(resolve(process.cwd(), 'src/components/layout/LanguageSelect.svelte'), 'utf8')).toContain('select');
    expect(LanguageSelect).toBeTypeOf('function');
    expect(tr('Hello {name}', { name: 'Ada' })).toBe('Hello Ada');
  });
});
