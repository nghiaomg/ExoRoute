import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { en } from '../../../src/lib/i18n';

const SRC = join(process.cwd(), 'src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const files = walk(SRC);
const sourceFiles = files.filter((file) => /\.(?:ts|tsx)$/.test(file));
const componentFiles = files.filter((file) => file.endsWith('.tsx'));

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

function decodeQuoted(raw: string): string {
  return raw.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, '\\');
}

test('every literal tr() key exists in the English catalog', () => {
  const catalog = en as Record<string, string>;
  const missing: string[] = [];
  for (const file of sourceFiles) {
    const rel = relative(SRC, file);
    if (rel.includes('lib/locales/') || rel.endsWith('lib/i18n.ts') || rel.includes('features/docs/docsCopy.ts') || rel.includes('features/docs/docsTranslations.ts')) continue;
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/\btr\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)) {
      const key = decodeQuoted(match[1] ?? match[2] ?? '');
      if (!/^[\w\s.,:;()/'"*+–—…{}-]+$/.test(key)) continue;
      if (!(key in catalog)) missing.push(`${rel}:${lineOf(text, match.index ?? 0)} missing key ${JSON.stringify(key)}`);
    }
  }
  assert.deepEqual(missing, [], `missing i18n keys:\n${missing.join('\n')}`);
});

test('every static SVG sprite reference resolves to a symbol in DashboardIconSprite', () => {
  const sprite = readFileSync(join(SRC, 'components/layout/DashboardIconSprite.tsx'), 'utf8');
  const iconIds = new Set([...sprite.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  const missing: string[] = [];
  for (const file of componentFiles) {
    const text = readFileSync(file, 'utf8');
    const rel = relative(SRC, file);
    for (const match of text.matchAll(/<use\b[^>]*\bhref="#([A-Za-z0-9_.-]+)"/g)) {
      const id = match[1]!;
      if (!iconIds.has(id)) missing.push(`${rel}:${lineOf(text, match.index ?? 0)} #${id}`);
    }
  }
  assert.deepEqual(missing, [], `missing icon symbols:\n${missing.join('\n')}`);
});

