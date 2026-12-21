import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../src/styles/v2.css', import.meta.url), 'utf8');

type Cascade = Record<string, string>;

function declarations(selector: string): Cascade {
  const index = css.indexOf(selector);
  assert.notEqual(index, -1, `missing CSS rule: ${selector}`);
  const open = css.indexOf('{', index);
  const close = css.indexOf('}', open);
  const result: Cascade = {};
  for (const declaration of css.slice(open + 1, close).split(';')) {
    const separator = declaration.indexOf(':');
    if (separator < 0) continue;
    const name = declaration.slice(0, separator).trim();
    if (name.startsWith('--')) result[name] = declaration.slice(separator + 1).trim();
  }
  return result;
}

function resolve(cascade: Cascade, key: string, seen = new Set<string>()): string {
  const value = cascade[key] ?? '';
  const match = /^var\((--[\w-]+)\)$/.exec(value);
  if (match && !seen.has(match[1])) return resolve(cascade, match[1], seen.add(match[1]));
  return value;
}

function luminance(color: string): number {
  const channels = color.replace('#', '').match(/.{2}/g);
  assert.ok(channels?.length === 3, `expected six-digit hex, got '${color}'`);
  const linear = channels.map((c) => parseInt(c, 16) / 255)
    .map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

for (const [name, selector] of [['light', ':root'], ['dark', '[data-theme="dark"]']] as const) {
  const cascade = { ...declarations(':root'), ...(name === 'dark' ? declarations(selector) : {}) };
  const get = (key: string): string => {
    const value = resolve(cascade, key);
    assert.match(value, /^#[0-9a-f]{6}$/i, `${name} ${key} must be a hex color, got '${value}'`);
    return value;
  };
  for (const [surfaceName, background] of [['paper', get('--paper')], ['surface', get('--surface')]] as const) {
    for (const token of ['--ink', '--ink-2'] as const) {
      const ratio = contrast(get(token), background);
      assert.ok(ratio >= 4.5, `${name}: ${token} on ${surfaceName} = ${ratio.toFixed(2)}:1`);
    }
    const focusRatio = contrast(get('--focus'), background);
    assert.ok(focusRatio >= 3, `${name}: focus on ${surfaceName} = ${focusRatio.toFixed(2)}:1`);
  }
  const accentRatio = contrast(get('--accent-ink'), get('--accent'));
  assert.ok(accentRatio >= 4.5, `${name}: accent-ink on accent = ${accentRatio.toFixed(2)}:1`);
}
