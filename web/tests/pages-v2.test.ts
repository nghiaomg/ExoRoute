import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('v2 dashboard pages use their sketch-style roots and feature styles', () => {
  const pages: Array<[string, string[], string]> = [
    ['web/src/features/providers/ProviderDetailsPage.svelte', ['tabs-bar', 'tab-panel', 'provider-detail-v2.css'], 'tabs-bar'],
    ['web/src/features/proxies/DashboardProxiesPage.svelte', ['proxy-grid', 'endpoint-list', 'proxy-foot'], 'proxy-grid'],
    ['web/src/features/quota/DashboardQuotaPage.svelte', ['quota-card-head', 'quota-provider', 'account-row'], 'quota-card-head'],
    ['web/src/features/settings/DashboardSettingsPage.svelte', ['settings-shell', 'settings-tabs', 'tab-panel'], 'settings-shell'],
    ['web/src/features/chat/DashboardChatPage.svelte', ['chat-shell', 'chat-history', 'chat-workspace'], 'chat-shell'],
    ['web/src/features/help/DashboardHelpPage.svelte', ['gateway-card', 'protocol-grid', 'help-grid'], 'gateway-card'],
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
    ['web/src/features/providers/provider-detail-v2.css', ['.tabs-bar', '.telemetry-strip', '.tab-panel']],
    ['web/src/features/proxies/proxies-v2.css', ['.proxy-grid', '.endpoint-list', '.proxy-foot']],
    ['web/src/features/quota/quota-v2.css', ['.quota-grid', '.quota-card-head', '.account-row']],
    ['web/src/features/settings/settings-v2.css', ['.settings-shell', '.settings-tabs', '.form-grid']],
    ['web/src/features/chat/chat-v2.css', ['.chat-shell', '.chat-history', '.chat-composer-dock']],
    ['web/src/features/help/help-v2.css', ['.gateway-card', '.protocol-grid', '.help-grid']],
  ];
  for (const [path, needles] of styles) {
    const css = source(path);
    for (const needle of needles) {
      assert.ok(css.includes(needle), `${path} should define ${needle}`);
    }
  }
});
