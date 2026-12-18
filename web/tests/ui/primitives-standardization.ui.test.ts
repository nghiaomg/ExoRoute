import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import OverviewRequests from '../../src/features/overview/OverviewRequests.svelte';
import OverviewOpsBar from '../../src/features/overview/OverviewOpsBar.svelte';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const sourcePath = (relative: string) => resolve(process.cwd(), relative.replace(/^web\//, ''));

afterEach(() => vi.restoreAllMocks());

describe('shared UI primitive standardization', () => {
  test('OverviewRequests search accepts input', async () => {
    render(OverviewRequests, { props: { tr, locale: 'en', requests: [], onNavigate: vi.fn() } });
    const input = screen.getByPlaceholderText('Filter by model') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'gpt' } });
    expect(input.value).toBe('gpt');
  });

  test('OverviewOpsBar checkbox toggles live updates', async () => {
    const onLiveChange = vi.fn();
    render(OverviewOpsBar, { props: { tr, locale: 'en', opsState: { endpoint: '127.0.0.1:8686', range: '24H', live: false, loading: false, updatedAt: null }, actions: { onRangeChange: vi.fn(), onRefresh: vi.fn(), onLiveChange } } });
    const toggle = screen.getByRole('checkbox', { name: 'Auto-refresh' });
    await fireEvent.click(toggle);
    await vi.waitFor(() => expect(onLiveChange).toHaveBeenCalledWith(true));
  });

  test('owned files contain no legacy important overrides', () => {
    const owned = ['web/src/features/docs/DocsLayout.svelte', 'web/src/features/overview/OverviewRequests.svelte', 'web/src/features/overview/OverviewOpsBar.svelte', 'web/src/features/providers/ProviderDetailHeader.svelte', 'web/src/features/providers/ProviderConfigDialog.svelte', 'web/src/features/providers/CodexAccountsPanel.svelte', 'web/src/features/providers/ProviderKeysCard.svelte', 'web/src/features/api-keys/ApiKeyBreakdown.svelte', 'web/src/features/api-keys/ApiKeyDetailPage.svelte', 'web/src/features/proxies/DashboardProxiesPage.svelte'];
    for (const relative of owned) {
      const text = readFileSync(sourcePath(relative), 'utf8');
      expect(text).not.toContain('!important');
      expect(text).not.toContain('margin-top: 16px');
    }
  });
});
