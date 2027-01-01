import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(process.cwd(), '..');

const obsoleteFiles = [
  'web/src/features/overview/OverviewCharts.svelte',
  'web/src/features/overview/OverviewHealth.svelte',
  'web/src/features/overview/OverviewQuickstart.svelte',
  'web/src/features/combos/ComboTargetEditor.svelte',
  'web/src/features/combos/ComboProviderPicker.svelte',
  'web/src/features/combos/ComboModelPicker.svelte',
  'web/src/features/combos/ComboReferencePicker.svelte',
  'web/src/features/combos/ComboChain.svelte',
  'web/src/features/combos/ComboDetailsDialog.svelte',
  'web/src/features/combos/ComboEditorDialog.svelte',
  'web/src/features/combos/ComboPreviewDialog.svelte',
  'web/src/features/combos/ComboTargetModelSelect.svelte',
  'web/src/features/combos/ComboTargetSelect.svelte',
  'web/src/features/combos/DashboardCombosPage.svelte',
  'web/src/lib/api/routes.ts',
  'web/src/lib/api/webhooks.ts',
  'web/src/components/ui/select-search.positioning.ts',
  'web/src/features/requests/request.live.ts',
  'web/svelte.config.js',
  'web/src/features/combos/combos.store.svelte.ts',
  'web/src/features/combos/combo-model-picker.store.svelte.ts',
  'web/src/features/combos/combos-v2.css',
  'assets/cli-demo.webp',
  'assets/hero-banner.jpg',
  'assets/ladybug-icon-on-a-layered-glass-background.webp',
  'scripts/solid_metrics.py',
  'scripts/split_inventory.py',
  'docs/omniroute',
  'docs/dsh-claude-theme',
  'RELEASE_v0.1.1.md',
];

const obsoleteText = [
  ['web/src/lib/locales/en.ts', 'Current process · v0.1.3'],
  ['web/src/features/combos/combo.types.ts', 'ComboTargetView'],
  ['src/admin/router.rs', '/api/v1/admin/routes'],
  ['src/admin/router.rs', 'get(combos::list_models)'],
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(svelte|css)$/.test(entry.name) ? [path] : [];
  });
}

test('obsolete 0.1.x files stay removed', () => {
  for (const file of obsoleteFiles) {
    assert.equal(existsSync(resolve(root, file)), false, `${file} should not exist`);
  }
  assert.ok(existsSync(resolve(root, 'docs/releases/RELEASE_v0.1.1.md')));
});

test('legacy strings, endpoints and utility classes stay removed', () => {
  for (const [file, needle] of obsoleteText) {
    assert.ok(!readFileSync(resolve(root, file), 'utf8').includes(needle), `${file} still contains ${needle}`);
  }
  const pattern = /border-line|bg-db-|text-db-|ring-db-|text-accent-strong/;
  for (const file of sourceFiles(resolve(root, 'web/src'))) {
    assert.ok(!pattern.test(readFileSync(file, 'utf8')), `${file} still uses a legacy utility class`);
  }
});
