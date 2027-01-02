import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Feature-boundary gate (AGENTS.md: "Feature boundaries").
 *
 * Frontend: a feature owns web/src/features/<name>/; features must not import
 * each other, and the shared layer (web/src/lib, web/src/components) must not
 * depend on a feature. Only the composition root (web/src/App.tsx, main.ts,
 * app/, app.store.ts, app.routing.ts) composes features, so neither a feature
 * nor the shared layer may import it.
 *
 * Rust: everything is one crate, so ordinary dependencies on shared modules
 * are allowed. Forbidden are a dependency between admin and gateway, a provider
 * adapter reaching into either, and support, infra, security or protocol
 * depending on the runtime state or anything built on it.
 *
 * Error messages name the move that fixes the violation so a later agent is
 * told where the code belongs, not only what is wrong.
 *
 * Existing violations live in the allowlists below with the planned move.
 * The lists may only shrink: a stale entry is itself an error.
 */

const root = process.cwd();

const webAllowlist = [];

const rustAllowlist = [
  // Adapter metadata (presets, capabilities) decides how a provider record is stored.
  { file: 'src/infra/db/rebuild.rs', target: 'provider_adapters' },
  { file: 'src/infra/db/routing/providers.rs', target: 'provider_adapters' },
];

// Feature-layer Rust modules: imports between different ones are cross-feature.
// Provider adapters are the shared adapter service below both API features, so
// they are held to the shared rule (never import admin/gateway) instead.
const rustFeatureModules = new Set(['admin', 'gateway']);
const rustSharedStrict = new Set(['support', 'provider_adapters']);
// Layers below the shared runtime state: state composes them, never the reverse.
const rustBelowState = new Set(['support', 'infra', 'security', 'protocol']);
const rustAboveState = new Set(['state', 'app', 'alerts', 'mcp', 'admin', 'gateway', 'provider_adapters']);
const rustTestLike = /(^|\/)(tests?\.rs|tests\/|test_support\.rs)/;

async function collect(directory, extensions) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(filePath, extensions));
    else if (extensions.has(path.extname(entry.name))) files.push(filePath);
  }
  return files;
}

const relativePath = (filePath) => path.relative(root, filePath).replaceAll(path.sep, '/');

function consumeAllowlist(list, predicate) {
  const entry = list.find((candidate) => predicate(candidate));
  if (!entry) return false;
  entry.used = true;
  return true;
}

const issues = [];
const acknowledged = [];

// ---------------------------------------------------------------------------
// Frontend: web/src
// ---------------------------------------------------------------------------
const webFiles = await collect(path.join(root, 'web', 'src'), new Set(['.ts', '.tsx']));
const compositionRoot = /^web\/src\/(?:App|main|app\/.+|app\.store|app\.routing)(?:\.tsx?)?$/;
const importPattern = /(?:from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g;

for (const filePath of webFiles) {
  const relative = relativePath(filePath);
  const text = await readFile(filePath, 'utf8');
  const owner = relative.match(/^web\/src\/features\/([^/]+)\//)?.[1] ?? null;
  const inShared = relative.startsWith('web/src/lib/') || relative.startsWith('web/src/components/');
  if (!owner && !inShared) continue;

  for (const match of text.matchAll(importPattern)) {
    const specifier = match[1];
    if (!specifier.startsWith('.')) continue;
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(relative), specifier));
    if (compositionRoot.test(resolved)) {
      issues.push(`${relative}: imports the app composition root (${specifier}). Pass the value in as a prop, or move the shared code to web/src/lib/.`);
      continue;
    }
    const target = resolved.match(/^web\/src\/features\/([^/]+)/)?.[1];
    if (!target || target === owner) continue;

    const planned = consumeAllowlist(webAllowlist, (entry) => entry.file === relative && specifier.startsWith(entry.specifier));
    const message = owner
      ? `${relative}: feature "${owner}" imports feature "${target}" (${specifier}). Move the shared code to web/src/lib/ and import it from there.`
      : `${relative}: the shared layer imports feature "${target}" (${specifier}). Move this module to the app composition root (web/src/App.tsx or web/src/app/) or into the feature.`;
    if (planned) acknowledged.push(message);
    else issues.push(message);
  }
}

// ---------------------------------------------------------------------------
// Rust: src
// ---------------------------------------------------------------------------
const rustFiles = await collect(path.join(root, 'src'), new Set(['.rs']));

function codeLines(text) {
  const lines = [];
  let inBlock = false;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (inBlock) {
      if (trimmed.includes('*/')) inBlock = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      inBlock = !trimmed.includes('*/');
      continue;
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
    lines.push(line.replace(/\/\/.*$/, ''));
  }
  return lines;
}

/** Names of the crate modules a file reaches, including `use crate::{a::x, b::y}` groups. */
function crateModules(code) {
  const modules = new Set([...code.matchAll(/crate::([a-z_]+)/g)].map((match) => match[1]));
  for (const group of code.matchAll(/crate::\{/g)) {
    let depth = 1;
    let entry = '';
    for (let index = group.index + group[0].length; index < code.length && depth > 0; index += 1) {
      const character = code[index];
      if (character === '{') depth += 1;
      else if (character === '}') depth -= 1;
      if (depth === 0 || (depth === 1 && character === ',')) {
        const name = entry.trim().match(/^[a-z_]+/)?.[0];
        if (name) modules.add(name);
        entry = '';
      } else {
        entry += character;
      }
    }
  }
  return modules;
}

for (const filePath of rustFiles) {
  const relative = relativePath(filePath);
  if (rustTestLike.test(relative)) continue;
  const owner = relative.split('/')[1];
  const text = await readFile(filePath, 'utf8');
  for (const target of crateModules(codeLines(text).join('\n'))) {
    const crossFeature = rustFeatureModules.has(owner) && rustFeatureModules.has(target) && target !== owner;
    const sharedReach = rustSharedStrict.has(owner) && rustFeatureModules.has(target);
    const upward = rustBelowState.has(owner) && rustAboveState.has(target);
    if (!crossFeature && !sharedReach && !upward) continue;
    const planned = consumeAllowlist(rustAllowlist, (entry) => entry.file === relative && entry.target === target);
    const message = `${relative}: module "${owner}" depends on module "${target}" (crate::${target}). Move the shared helper to src/support/ or src/security/, or invert the dependency with a trait/port.`;
    if (planned) acknowledged.push(message);
    else issues.push(message);
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
for (const entry of [...webAllowlist, ...rustAllowlist]) {
  if (!entry.used) {
    issues.push(`stale allowlist entry: ${entry.file} (${entry.specifier ?? entry.target}). Remove it once the violation is fixed.`);
  }
}

if (acknowledged.length > 0) {
  console.info(`Feature boundary: ${acknowledged.length} acknowledged existing violation(s) scheduled for a move.`);
  for (const message of acknowledged) console.info(` - ${message}`);
}

if (issues.length > 0) {
  console.error(`Feature boundary violations: ${issues.length}.`);
  for (const message of issues) console.error(` - ${message}`);
  process.exitCode = 1;
} else {
  console.info('Feature boundary check passed.');
}
