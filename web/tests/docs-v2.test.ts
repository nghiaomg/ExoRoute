import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('v2 docs pages use the sketch docs shell and content classes', () => {
  const shell = source('web/src/features/docs/DocsLayout.svelte');
  for (const needle of ['docs-workspace', 'docs-sidebar', 'docs-main', 'docs-topbar', 'docs-body', 'docs-pager']) {
    assert.ok(shell.includes(needle), `DocsLayout should contain ${needle}`);
  }

  const pages: Array<[string, string[]]> = [
    ['web/src/features/docs/DocsHomePage.svelte', ['docs-hero', 'docs-badge-row', 'docs-flow']],
    ['web/src/features/docs/DocsQuickstartPage.svelte', ['docs-step-grid', 'docs-step-card', 'docs-checklist']],
    ['web/src/features/docs/DocsIntegrationsPage.svelte', ['docs-table-wrap', 'docs-callout', 'docs-guide-grid', 'docs-troubleshooting']],
    ['web/src/features/docs/DocsReferencePage.svelte', ['docs-table-wrap', 'docs-table', 'docs-kicker-line']],
  ];
  for (const [path, needles] of pages) {
    const text = source(path);
    for (const needle of needles) {
      assert.ok(text.includes(needle), `${path} should contain ${needle}`);
    }
  }
});
