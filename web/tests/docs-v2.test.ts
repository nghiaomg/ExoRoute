import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('v2 docs pages use the sketch docs shell and content classes', () => {
  const shell = source('web/src/features/docs/DocsLayoutSolid.tsx');
  for (const needle of ['docs-workspace', 'docs-sidebar', 'docs-main', 'docs-topbar', 'docs-body', 'docs-pager']) {
    assert.ok(shell.includes(needle), `DocsLayout should contain ${needle}`);
  }

  const pages: Array<[string, string[]]> = [
    ['web/src/features/docs/DocsHomePageSolid.tsx', ['docs-hero', 'docs-badge-row', 'docs-flow']],
    ['web/src/features/docs/DocsQuickstartPageSolid.tsx', ['docs-step-grid', 'docs-step-card', 'docs-checklist']],
    ['web/src/features/docs/DocsIntegrationsPageSolid.tsx', ['docs-table-wrap', 'docs-callout', 'docs-guide-grid', 'docs-troubleshooting']],
    ['web/src/features/docs/DocsReferencePageSolid.tsx', ['docs-table-wrap', 'docs-table', 'docs-kicker-line']],
  ];
  for (const [path, needles] of pages) {
    const text = source(path);
    for (const needle of needles) {
      assert.ok(text.includes(needle), `${path} should contain ${needle}`);
    }
  }
});
