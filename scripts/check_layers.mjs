import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

globalThis.root = process.cwd();
globalThis.sourceRoot = path.join(root, 'web', 'src');
globalThis.extensions = new Set(['.ts', '.svelte']);

globalThis.layerOf = (relative) => {
  if (relative === 'web/src/App.svelte' || relative === 'web/src/main.ts') return 'A';
  if (relative.startsWith('web/src/app/')) return 'A';
  if (relative.startsWith('web/src/app.store.') || relative.startsWith('web/src/app.routing')) return 'A';
  globalThis.feature = relative.match(/^web\/src\/features\/([^/]+)\//);
  if (feature) return 'B';
  if (relative.startsWith('web/src/lib/') || relative.startsWith('web/src/components/')) return 'C';
  return null;
};

globalThis.collect = async (directory) => {
  globalThis.entries = await readdir(directory, { withFileTypes: true });
  globalThis.files = [];
  for (const entry of entries) {
    globalThis.filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(filePath));
    else if (extensions.has(path.extname(entry.name))) files.push(filePath);
  }
  return files;
};

globalThis.relativePath = (filePath) => path.relative(root, filePath).replaceAll(path.sep, '/');
globalThis.importPattern = /(?:from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g;

globalThis.allowed = (from, to) => {
  if (!to) return true;
  if (from === 'A') return true;
  if (from === 'B') return to === 'B' || to === 'C';
  return to === 'C';
};

globalThis.sameFeature = (relative, target) => {
  globalThis.owner = relative.match(/^web\/src\/features\/([^/]+)\//)?.[1];
  globalThis.other = target.match(/^web\/src\/features\/([^/]+)\//)?.[1];
  return Boolean(owner && other && owner === other);
};

globalThis.issues = [];
for (const filePath of await collect(sourceRoot)) {
  globalThis.relative = relativePath(filePath);
  globalThis.from = layerOf(relative);
  if (!from) continue;
  globalThis.text = await readFile(filePath, 'utf8');
  for (const match of text.matchAll(importPattern)) {
    globalThis.specifier = match[1];
    if (!specifier.startsWith('.')) continue;
    globalThis.resolved = path.posix.normalize(path.posix.join(path.posix.dirname(relative), specifier));
    globalThis.to = layerOf(resolved);
    if (!allowed(from, to)) {
      issues.push(`${relative}: layer ${from} imports layer ${to ?? 'unknown'} via ${specifier}. Shared code belongs in web/src/lib or web/src/components (layer C); only layer A composes features.`);
      continue;
    }
    if (from === 'B' && to === 'B' && !sameFeature(relative, resolved)) {
      issues.push(`${relative}: feature imports another feature via ${specifier}. Move shared code to layer C.`);
    }
  }
}

if (issues.length > 0) {
  console.error(`Layer violations: ${issues.length}.`);
  for (const issue of issues) console.error(` - ${issue}`);
  process.exitCode = 1;
} else {
  console.info('Layer A/B/C check passed.');
}
