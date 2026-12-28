import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('v2 dashboard pages use their sketch-style roots and feature styles', () => {
  const pages: Array<[string, string[], string]> = [
    ['web/src/features/providers/ProviderDetailsPage.svelte', ['role="tablist"', 'role="tabpanel"'], 'role="tablist"'],
    ['web/src/features/proxies/DashboardProxiesPageSolid.tsx', ['min-[760px]:grid-cols-2', 'Endpoint selection', 'DashboardProxiesPageSolid'], 'min-[760px]:grid-cols-2'],
    ['web/src/features/overview/DashboardOverviewPageSolid.tsx', ['OverviewTrafficChartSolid', 'OverviewRequestsSolid', 'metrics'], 'OverviewTrafficChartSolid'],
    ['web/src/features/combos/DashboardCombosPageSolid.tsx', ['ComboEditorDialogSolid', 'ComboChainSolid', 'data-combo-card'], 'ComboEditorDialogSolid'],
    ['web/src/features/quota/DashboardQuotaPageSolid.tsx', ['quota-grid', 'QuotaProviderCardSolid'], 'quota-grid'],
    ['web/src/features/quota/QuotaProviderCardSolid.tsx', ['quota-card-head', 'quota-provider', 'account-row'], 'quota-card-head'],
    ['web/src/features/settings/DashboardSettingsPage.svelte', ['role="tablist"', 'role="tabpanel"', 'grid gap-[18px]'], 'grid gap-[18px]'],
    ['web/src/features/chat/DashboardChatPage.svelte', ['chat-layout', 'chat-side', 'chat-main'], 'chat-surface'],
    ['web/src/features/help/DashboardHelpPageSolid.tsx', ['grid-cols-4', 'min-[1001px]:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]', 'Gateway endpoint'], 'grid-cols-4'],
  ];
  for (const [path, needles, marker] of pages) {
    const text = source(path);
    for (const needle of needles) {
      assert.ok(text.includes(needle), `${path} should contain ${needle}`);
    }
    assert.ok(text.includes(marker), `${path} keeps the ${marker} root`);
  }
});

test('v2 page styles define the sketch component classes', () => {
  const styles: Array<[string, string[]]> = [
    ['web/src/features/quota/quota-v2.css', ['.quota-grid', '.quota-card-head', '.account-row']],
    ['web/src/features/chat/chat-v2.css', ['.chat-layout', '.chat-side', '.chat-main']],
  ];
  for (const [path, needles] of styles) {
    const css = source(path);
    for (const needle of needles) {
      assert.ok(css.includes(needle), `${path} should define ${needle}`);
    }
  }
});
