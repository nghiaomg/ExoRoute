import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, test } from 'vitest';

const SRC = join(process.cwd(), 'src');

interface Rule { selector: string; body: string; media: string[] }

function stylesheets(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return stylesheets(path);
    return path.endsWith('.css') ? [path] : [];
  });
}

function parseRules(css: string, media: string[] = []): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  let index = 0;
  while (index < text.length) {
    const open = text.indexOf('{', index);
    if (open === -1) break;
    const selector = text.slice(index, open).trim();
    let depth = 1;
    let cursor = open + 1;
    while (cursor < text.length && depth > 0) {
      if (text[cursor] === '{') depth += 1;
      else if (text[cursor] === '}') depth -= 1;
      cursor += 1;
    }
    const body = text.slice(open + 1, cursor - 1);
    if (selector.startsWith('@')) {
      const condition = selector.startsWith('@media') ? selector : null;
      rules.push(...parseRules(body, condition ? [...media, condition] : media));
    } else if (selector) {
      rules.push({ selector, body, media });
    }
    index = cursor;
  }
  return rules;
}

function declarations(rules: Rule[], selector: string, mediaFilter: (media: string[]) => boolean = () => true): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of rules) {
    if (!mediaFilter(rule.media)) continue;
    if (!rule.selector.split(',').map((part) => part.trim()).includes(selector)) continue;
    for (const declaration of rule.body.split(';')) {
      const colon = declaration.indexOf(':');
      if (colon === -1) continue;
      out[declaration.slice(0, colon).trim().toLowerCase()] = declaration.slice(colon + 1).trim();
    }
  }
  return out;
}

const sheets = stylesheets(SRC).map((path) => ({ path, label: relative(process.cwd(), path), rules: parseRules(readFileSync(path, 'utf8')) }));
const v2 = sheets.find((sheet) => sheet.label === 'src/styles/v2.css');
if (!v2) throw new Error('src/styles/v2.css is missing');
const v2Rules = v2.rules;
const mobile = (media: string[]) => media.some((condition) => /max-width:\s*900px/.test(condition));

describe('horizontal overflow containment', () => {
  test('the shell never hides horizontal overflow instead of containing it', () => {
    const leaks: string[] = [];
    const allRules = sheets.flatMap((sheet) => sheet.rules);
    for (const selector of ['html', 'body', '#app', '.app', '.main-col', '.content', '.docs-workspace']) {
      const declared = declarations(allRules, selector);
      const value = declared['overflow-x'] ?? declared['overflow'] ?? 'visible';
      if (/hidden|clip/.test(value)) leaks.push(`${selector} { overflow: ${value} }`);
    }
    expect(leaks).toEqual([]);
  });

  test('the shell does not apply overflow clipping utilities', () => {
    const shell = readFileSync(join(SRC, 'components/layout/DashboardAppShellSolid.tsx'), 'utf8');
    expect(shell).not.toMatch(/class="[^"]*\boverflow-x-hidden\b/);
  });

  test('auto-fill grids never force a track wider than the viewport', () => {
    const oversized: string[] = [];
    for (const sheet of sheets) {
      for (const rule of sheet.rules) {
        const template = /grid-template-columns:\s*([^;]+)/.exec(rule.body)?.[1] ?? '';
        if (!/repeat\(\s*auto-(fill|fit)/.test(template)) continue;
        const flexible = template.replace(/minmax\(\s*min\([^)]*\)\s*,/g, 'minmax(');
        for (const match of flexible.matchAll(/minmax\(\s*(\d+(?:\.\d+)?)(px|rem)/g)) {
          oversized.push(`${sheet.label}: ${rule.selector} track minimum ${match[0]}`);
        }
        for (const match of flexible.matchAll(/repeat\(\s*auto-(?:fill|fit),\s*(\d+(?:\.\d+)?)(px|rem)/g)) {
          oversized.push(`${sheet.label}: ${rule.selector} fixed track ${match[0]}`);
        }
      }
    }
    expect(oversized).toEqual([]);
  });

  test('inline SVG icons carry their own size so they cannot stretch a row', () => {
    const icon = declarations(v2Rules, 'svg.icon');
    expect(icon.width).toBeTruthy();
    expect(icon.height).toBeTruthy();
    expect(icon.flex).toMatch(/^(none|0)/);
  });

  test('page and docs article columns shrink to the viewport', () => {
    const shell = readFileSync(join(SRC, 'components/layout/DashboardAppShellSolid.tsx'), 'utf8');
    expect(shell).toContain('grid-cols-[minmax(0,1fr)]');
    const rigid: string[] = [];
    for (const selector of ['.docs-page', '.docs-article-section', '.docs-reference-section', '.docs-safety-section']) {
      const rules = sheets.flatMap((sheet) => sheet.rules);
      const track = declarations(rules, selector)['grid-template-columns'] ?? '';
      if (!/^minmax\(\s*0/.test(track)) rigid.push(`${selector}: ${track || 'no explicit track'}`);
    }
    expect(rigid).toEqual([]);
  });

  test('content layout has no legacy stylesheet rules', () => {
    const leftovers = sheets.flatMap((sheet) => sheet.rules)
      .filter((rule) => rule.selector.split(',').map((part) => part.trim())
        .some((selector) => ['.content', '.content > *', '.content--tight'].includes(selector)));
    expect(leftovers).toEqual([]);
  });

  test('the mobile navigation rail wraps instead of forcing one row', () => {
    const unwrapped: string[] = [];
    for (const selector of ['.side-group', '.nav', '.nav ul']) {
      const declared = declarations(v2Rules, selector, mobile);
      if (!/wrap/.test(declared['flex-wrap'] ?? '')) unwrapped.push(`${selector}: ${declared['flex-wrap'] ?? 'nowrap'}`);
    }
    expect(unwrapped).toEqual([]);
  });

  test('topbar controls shrink and wrap inside the shell', () => {
    const topbar = declarations(v2Rules, '.top-actions');
    expect(topbar['flex-wrap']).toBe('wrap');
    expect(declarations(v2Rules, '.profile strong')['min-width']).toBe('0');
    expect(declarations(v2Rules, '.docs-topbar')['flex-wrap']).toBe('wrap');
    expect(declarations(v2Rules, '.docs-pager a')['min-width']).toBe('0');
  });

  test('chart axis edge labels stay inside the plot', () => {
    expect(declarations(v2Rules, '.axis > span:first-child').transform).toBe('none');
    expect(declarations(v2Rules, '.axis > span:last-child').transform).toContain('translateX(-100%)');
  });
});
