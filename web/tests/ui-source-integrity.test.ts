import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { en } from '../src/lib/i18n';

const SRC = join(process.cwd(), 'src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
const files = walk(SRC);
const svelteFiles = files.filter((file) => file.endsWith('.svelte'));
const sourceFiles = files.filter((file) => file.endsWith('.svelte') || file.endsWith('.ts'));

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

function decodeQuoted(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, '\\');
}

test('no mechanical store.* token corruption remains in markup, classes, CSS or translation keys', () => {
  const problems: string[] = [];
  for (const file of svelteFiles) {
    const text = readFileSync(file, 'utf8');
    const rel = relative(process.cwd(), file);

    for (const match of text.matchAll(/\b(?:class|id|aria-labelledby|aria-controls|type|href|for)="([^"]*)"/g)) {
      const value = match[1]!;
      const outsideInterpolation = value.replace(/\{[^{}]*\}/g, '');
      if (/store\.[A-Za-z][\w.-]*/.test(outsideInterpolation) || /focusRing=\{/.test(outsideInterpolation)) {
        problems.push(`${rel}:${lineOf(text, match.index ?? 0)} malformed attribute ${match[0].slice(0, 90)}`);
      }
    }
    for (const style of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
      const body = style[1]!;
      if (/store\.[A-Za-z]/.test(body)) {
        problems.push(`${rel}:${lineOf(text, (style.index ?? 0) + (style[0].indexOf(body)))} corrupted <style> selector`);
      }
    }
    for (const match of text.matchAll(/\btr\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)) {
      const key = decodeQuoted(match[1] ?? match[2] ?? '');
      if (/\bstore\.[A-Za-z]/.test(key)) {
        problems.push(`${rel}:${lineOf(text, match.index ?? 0)} corrupted tr key ${JSON.stringify(key)}`);
      }
    }
    for (const match of text.matchAll(/^\s+(?:notice|dialogNotice|errorText|message)=\{store\.[^}]+\}\s*$/gm)) {
      problems.push(`${rel}:${lineOf(text, match.index ?? 0)} literal expression rendered as text`);
    }
  }
  assert.deepEqual(problems, [], `corrupted UI source findings:\n${problems.join('\n')}`);
});

test('every literal tr() key exists in the English catalog', () => {
  const catalog = en as Record<string, string>;
  const missing: string[] = [];
  for (const file of sourceFiles) {
    const rel = relative(process.cwd(), file);
    if (rel.includes('lib/locales/') || rel.endsWith('lib/i18n.ts') || rel.includes('features/docs/docsCopy.ts') || rel.includes('features/docs/docsTranslations.ts')) continue;
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/\btr\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)) {
      const key = decodeQuoted(match[1] ?? match[2] ?? '');
      // Ignore ternaries/formatting expressions picked up by the conservative scan.
      if (!/^[\w\s.,:;()/'"*+–—…{}-]+$/.test(key)) continue;
      if (!(key in catalog)) missing.push(`${rel}:${lineOf(text, match.index ?? 0)} missing key ${JSON.stringify(key)}`);
    }
  }
  assert.deepEqual(missing, [], `missing i18n keys:\n${missing.join('\n')}`);
});

test('every static SVG sprite reference resolves to a symbol in DashboardIconSprite', () => {
  const sprite = readFileSync(join(SRC, 'components/layout/DashboardIconSprite.svelte'), 'utf8');
  const iconIds = new Set([...sprite.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  const missing: string[] = [];
  for (const file of svelteFiles) {
    const text = readFileSync(file, 'utf8');
    const rel = relative(process.cwd(), file);
    for (const match of text.matchAll(/<use\b[^>]*\bhref="#([A-Za-z0-9_.-]+)"/g)) {
      const id = match[1]!;
      if (!iconIds.has(id)) missing.push(`${rel}:${lineOf(text, match.index ?? 0)} #${id}`);
    }
  }
  assert.deepEqual(missing, [], `missing icon symbols:\n${missing.join('\n')}`);
});

test('dashboard shell exposes exactly one main landmark and settings uses its style root', () => {
  const shell = readFileSync(join(SRC, 'components/layout/DashboardAppShellSolid.tsx'), 'utf8');
  assert.equal((shell.match(/<main\b/g) ?? []).length, 1, 'DashboardAppShell should render exactly one <main>');
  assert.ok(shell.includes('<main id="main-content"'), 'DashboardAppShell should expose the main content target');
  assert.ok(shell.includes('{props.children}'), 'DashboardAppShell should render route content inside its main landmark');
  const settings = readFileSync(join(SRC, 'features/settings/DashboardSettingsPage.svelte'), 'utf8');
  assert.ok(settings.includes('role="tablist"'), 'settings page renders the tab list');
  assert.ok(!settings.includes('store.settings-view'), 'settings page keeps the corrupted root out');
});

test('unfinished placeholder copy is not shipped in provider dialogs or docs', () => {
  const config = readFileSync(join(SRC, 'features/providers/ProviderConfigDialog.svelte'), 'utf8');
  assert.ok(!config.includes('bla bla'));
  assert.ok(!config.includes('x-test'));
  const create = readFileSync(join(SRC, 'features/providers/ProviderCreateDialog.svelte'), 'utf8');
  assert.ok(!create.includes('[REDACTED CREDENTIAL]'));
  const docsLayout = readFileSync(join(SRC, 'features/docs/DocsLayoutSolid.tsx'), 'utf8');
  assert.ok(!docsLayout.includes('0.1.3'), 'docs layout renders DASHBOARD_VERSION instead of a stale literal');
});

test('v2 dark theme keeps readable surfaces and borders', () => {
  const css = readFileSync(join(SRC, 'styles/v2.css'), 'utf8');
  const index = css.indexOf('[data-theme="dark"]');
  assert.notEqual(index, -1);
  const dark = css.slice(index, css.indexOf('}', index));
  assert.match(dark, /--paper:\s*#[0-9a-f]{6};/i);
  assert.match(dark, /--surface:\s*#[0-9a-f]{6};/i);
  assert.match(dark, /--rule:\s*#[0-9a-f]{6};/i);
});

test('v2 buttons keep danger states out of primary actions', () => {
  const css = readFileSync(join(SRC, 'styles/v2.css'), 'utf8');
  assert.ok(css.includes('.btn--solid'), 'primary button class exists');
  assert.ok(css.includes('.btn--danger'), 'danger button class exists');
  assert.ok(!/\.btn--solid\.btn--danger/.test(css), 'danger never uses primary paint');
});

test('layout CSS files never use the store.* identifiers copied into selectors', () => {
  const cssFiles = files.filter((file) => file.endsWith('.css'));
  const broken = cssFiles.filter((file) => /store\.[A-Za-z]/.test(readFileSync(file, 'utf8'))).map((file) => relative(process.cwd(), file));
  assert.deepEqual(broken, []);
});

test('docs layout classes are isolated from the legacy docs.css sheet and docs kickers are localized', () => {
  const layout = readFileSync(join(SRC, 'features/docs/DocsLayoutSolid.tsx'), 'utf8');
  assert.ok(layout.includes('class="docs-topbar"'));
  assert.ok(!layout.includes('docs-layout-topbar'));
  for (const file of ['DocsQuickstartPageSolid.tsx', 'DocsReferencePageSolid.tsx', 'DocsIntegrationsPageSolid.tsx']) {
    const text = readFileSync(join(SRC, 'features/docs', file), 'utf8');
    assert.ok(!/VERIFY THE PATH|CHECK BEFORE YOU SCALE|HTTP SURFACE|CONNECTION CONTRACT|LAST CHECK|JUMP TO/.test(text), `${file} must not hardcode English kickers`);
  }
});
