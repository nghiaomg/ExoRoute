import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/svelte';
import type { Translate } from '../../src/lib/format';
import OverviewRequestsSolid from '../../src/features/overview/OverviewRequestsSolid';
import { cleanupSolid, renderSolid } from './solid-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const sourcePath = (relative: string) => resolve(process.cwd(), relative.replace(/^web\//, ''));

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('shared UI primitive standardization', () => {
  test('OverviewRequests search accepts input', async () => {
    renderSolid(OverviewRequestsSolid, { tr, locale: 'en', requests: [], onNavigate: vi.fn() });
    const input = screen.getByPlaceholderText('Filter by model') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'gpt' } });
    expect(input.value).toBe('gpt');
  });

  test('owned files contain no legacy important overrides', () => {
    const owned = ['web/src/features/docs/DocsLayoutSolid.tsx', 'web/src/features/overview/OverviewRequestsSolid.tsx', 'web/src/features/providers/ProviderDetailHeader.svelte', 'web/src/features/providers/ProviderConfigDialog.svelte', 'web/src/features/providers/ProviderKeysCard.svelte', 'web/src/features/api-keys/ApiKeyBreakdown.svelte', 'web/src/features/api-keys/ApiKeyDetailPage.svelte', 'web/src/features/proxies/DashboardProxiesPageSolid.tsx'];
    for (const relative of owned) {
      const text = readFileSync(sourcePath(relative), 'utf8');
      expect(text).not.toContain('!important');
      expect(text).not.toContain('margin-top: 16px');
    }
  });
});
