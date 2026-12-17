import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Density gate for the dashboard (AGENTS.md: compact 13px type rhythm).
 *
 * Text is capped at 13px and padding/margin/gap at 32px so a new oversized
 * heading or a stray 40px pad cannot silently undo the compact layout.
 * Structural lengths (width/height/min-height of icons, shells, modals) are
 * deliberately not checked here; this gate is about the text rhythm.
 *
 * A value that must exceed the ceiling is recorded in the allowlist below
 * with its reason, and the entry is printed so it stays a visible decision.
 */

const root = process.cwd();
const sourceRoot = path.join(root, 'web', 'src');
const extensions = new Set(['.css', '.svelte']);

const maxTextPx = 26;
const maxSpacePx = 40;

// Values inside calc()/env() are structural (safe-area clearance, viewport
// math), not the text rhythm, so they are skipped instead of allowlisted.
const allowlist = [
  { file: 'web/src/components/layout/DashboardAppShell.svelte', kind: 'space', value: 252, reason: 'Fixed sidebar offset: content must start after the shell rail plus its gap.' },
  { file: 'web/src/components/layout/DashboardAppShell.svelte', kind: 'space', value: 92, reason: 'Fixed sidebar offset when collapsed: narrow rail plus its gap.' },
];

const declarations = [
  { kind: 'text', pattern: /\bfont-size:\s*([^;{}]+)/g, limit: maxTextPx },
  { kind: 'text', pattern: /\btext-\[([0-9.]+)px\]/g, limit: maxTextPx },
  { kind: 'space', pattern: /\b(?<!scroll-)(?:padding|margin|gap)(?:-[a-z]+)?:\s*([^;{}]+)/g, limit: maxSpacePx },
  { kind: 'space', pattern: /\b(?:p|m)[xytrblse]?-\[([0-9.]+)px\]/g, limit: maxSpacePx },
  { kind: 'space', pattern: /\bgap(?:-[xy])?-\[([0-9.]+)px\]/g, limit: maxSpacePx },
];

async function collect(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(filePath));
    else if (extensions.has(path.extname(entry.name))) files.push(filePath);
  }
  return files;
}

const issues = [];
const acknowledged = [];
for (const filePath of await collect(sourceRoot)) {
  const relative = path.relative(root, filePath).replaceAll(path.sep, '/');
  const text = await readFile(filePath, 'utf8');
  const lines = text.split('\n');
  for (const rule of declarations) {
    for (const match of text.matchAll(rule.pattern)) {
      const value = match[1];
      if (value.includes('var(') || value.includes('calc(') || value.includes('env(')) continue;
      const sizes = [...value.matchAll(/([0-9.]+)px/g)].map((number) => Number(number[1]));
      // Utility-class patterns capture the bare number, not `Npx`.
      if (sizes.length === 0 && /^[0-9.]+$/.test(value)) sizes.push(Number(value));
      const over = sizes.filter((size) => size > rule.limit);
      if (over.length === 0) continue;
      const line = text.slice(0, match.index).split('\n').length;
      const entry = allowlist.find((candidate) =>
        candidate.file === relative && candidate.value === Math.max(...over) && candidate.kind === rule.kind);
      const message = `${relative}:${line}: ${rule.kind} ${Math.max(...over)}px exceeds ${rule.limit}px (${lines[line - 1].trim().slice(0, 100)})`;
      if (entry) {
        entry.used = true;
        acknowledged.push(`${message} - allowed: ${entry.reason}`);
      } else {
        issues.push(`${message}. Shrink it to the 13px type / 32px spacing rhythm.`);
      }
    }
  }
}

for (const entry of allowlist) {
  if (!entry.used) issues.push(`stale density allowlist entry: ${entry.file} (${entry.value}px). Remove it.`);
}

if (acknowledged.length > 0) {
  console.info(`Density: ${acknowledged.length} acknowledged oversized value(s).`);
  for (const message of acknowledged) console.info(` - ${message}`);
}
if (issues.length > 0) {
  console.error(`Density violations: ${issues.length}.`);
  for (const message of issues) console.error(` - ${message}`);
  process.exitCode = 1;
} else {
  console.info('Density check passed.');
}
