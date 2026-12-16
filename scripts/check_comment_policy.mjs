import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Comment-policy gate (AGENTS.md: "Feature boundaries").
 *
 * A comment must explain current behavior as an invariant, not narrate the
 * history of the code or justify a temporary patch: stale history misleads a
 * later agent into treating a patch as intent. Errors block; warnings are the
 * softer history vocabulary that still needs a human rewrite.
 */

const root = process.cwd();
const sourceRoots = [path.join(root, 'src'), path.join(root, 'web', 'src')];
const extensions = new Set(['.rs', '.ts', '.svelte', '.css']);

// A violation here must be fixed at the root cause, not excused by editing the
// comment. Allowlist an entry only while a specific cleanup is scheduled.
const errorRules = [
  { id: 'temporary-patch', pattern: /\b(TODO|FIXME|HACK|XXX)\b/, hint: 'Finish the work or open a tracked issue; do not leave a TODO in source.' },
  { id: 'temporary-patch', pattern: /\b(workaround|for now|hotfix|band-aid|stopgap|quick fix)\b/i, hint: 'Fix the root cause instead of documenting the patch.' },
  { id: 'temporary-patch', pattern: /\b(temporary|quick)\s+(fix|patch|hack|workaround)\b/i, hint: 'Fix the root cause instead of documenting the patch.' },
  { id: 'history', pattern: /\b(previously|formerly|originally)\b/i, hint: 'Describe the current invariant, not what the code used to do.' },
  { id: 'milestone', pattern: /\bM\d{2,3}\b/, hint: 'Remove milestone markers; the code must explain itself.' },
];
const warnRules = [
  { id: 'history', pattern: /\bused to\b/i },
  { id: 'history', pattern: /\bno longer\b/i },
  { id: 'legacy', pattern: /\blegacy\b/i },
];

const errorAllowlist = [];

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

const relativePath = (filePath) => path.relative(root, filePath).replaceAll(path.sep, '/');

function comments(text, extension) {
  const result = [];
  const addBlock = (match, pattern) => {
    const startLine = text.slice(0, match.index).split('\n').length;
    match[0].split('\n').forEach((line, offset) => result.push({ line: startLine + offset, text: line }));
  };
  if (extension !== '.svelte') {
    for (const match of text.matchAll(/\/\/[^\n]*/g)) addBlock(match, null);
    for (const match of text.matchAll(/\/\*[\s\S]*?\*\//g)) addBlock(match, null);
  } else {
    for (const match of text.matchAll(/<!--[\s\S]*?-->/g)) addBlock(match, null);
    for (const match of text.matchAll(/\/\/[^\n]*/g)) addBlock(match, null);
    for (const match of text.matchAll(/\/\*[\s\S]*?\*\//g)) addBlock(match, null);
  }
  return result;
}

const files = (await Promise.all(sourceRoots.map(collect))).flat();
const errors = [];
const warnings = [];

for (const filePath of files) {
  const relative = relativePath(filePath);
  const text = await readFile(filePath, 'utf8');
  for (const comment of comments(text, path.extname(filePath))) {
    const body = comment.text.trim();
    if (!body) continue;
    for (const rule of errorRules) {
      if (!rule.pattern.test(body)) continue;
      const allowed = errorAllowlist.find((entry) => entry.file === relative && rule.pattern.test(entry.pattern));
      if (allowed) { allowed.used = true; continue; }
      errors.push(`${relative}:${comment.line}: [${rule.id}] ${body.slice(0, 140)}\n    -> ${rule.hint}`);
    }
    for (const rule of warnRules) {
      if (rule.pattern.test(body)) warnings.push(`${relative}:${comment.line}: [${rule.id}?] ${body.slice(0, 140)}`);
    }
  }
}

for (const entry of errorAllowlist) {
  if (!entry.used) errors.push(`stale allowlist entry: ${entry.file} (${entry.pattern}). Remove it once the comment is fixed.`);
}

if (warnings.length > 0) {
  console.warn(`Comment policy: ${warnings.length} history-flavoured comment(s) to review (not blocking).`);
  for (const warning of warnings) console.warn(` - ${warning}`);
}

if (errors.length > 0) {
  console.error(`Comment policy violations: ${errors.length}.`);
  for (const error of errors) console.error(` - ${error}`);
  process.exitCode = 1;
} else {
  console.info('Comment policy check passed.');
}
