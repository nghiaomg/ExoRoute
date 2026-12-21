import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

globalThis.source = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

globalThis.helpMarkup = [
  'web/src/features/help/DashboardHelpPage.svelte',
  'web/src/features/help/DiagnosticPreview.svelte',
];

test('help markup is styled with Tailwind utilities', () => {
  for (const path of helpMarkup) {
    globalThis.text = source(path);
    assert.ok(text.includes('class='), `${path} should carry utility classes`);
    globalThis.withoutSvgIds = text.replace(/help-(?:topics|codes|arrow|pulse)/g, '');
    assert.ok(!/class="[^"]*\b(?:help|gateway|protocol|diag|topic|faq|page|stack)-[a-z]/.test(withoutSvgIds), `${path} should not rely on help-specific classes`);
  }
});

test('help feature ships no stylesheet', () => {
  assert.equal(existsSync(new URL('../../web/src/features/help/help-v2.css', import.meta.url)), false);
  for (const path of helpMarkup) {
    assert.ok(!source(path).includes('.css'), `${path} should not import a stylesheet`);
  }
});
