import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();

// The budget is a review trigger, not a formatting target. A file that genuinely
// owns one large responsibility is declared in `oversizedAllowlist` with its
// reason rather than split into pass-through modules to fit the number: AGENTS.md
// settles which split is right, and it is not a line count.
const budget = 800;

// Production files that exceed the budget on purpose. Every entry carries a
// reason and is printed, so keeping a large file is a recorded decision rather
// than an accident. Prefer restructuring; use this only when the file really does
// own the responsibility.
const oversizedAllowlist = new Map([
  ['web/src/styles/dashboard/base.css', 'Generated shared shell and design-system stylesheet sourced from one reference style block; keeping it cohesive preserves cascade order.'],
  ['web/src/styles/components.css', 'Single design-system stylesheet: tokens, shell, page primitives and shared action styles depend on one cascade order; splitting would reorder rules without a cohesion gain.'],
  ['web/src/features/combos/DashboardCombosPage.svelte', 'Combo list, editor dialog, and target picker share one page-level state machine; splitting now would scatter the dirty-check snapshot across components without a cohesion gain.'],
  ['src/admin/combos/mod.rs', 'Combo CRUD, idempotent create, optimistic-concurrency updates and list pagination share one transaction helper set; splitting would scatter the save path across modules without a cohesion gain.'],
  ['web/src/features/providers/DashboardProvidersPage.svelte', 'Provider catalog, detail routing, keys dialog and catalog checks share one page-level state machine; splitting now would scatter provider state across components without a cohesion gain.'],

]);

const sourceRoots = [path.join(root, 'src'), path.join(root, 'web', 'src')];
const extensions = new Set(['.rs', '.ts', '.svelte', '.css']);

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

function productionLineCount(text, extension) {
  if (extension !== '.rs') return text.split(/\r?\n/).length;
  const testMarker = text.search(/\n\s*#\[cfg\(test\)\]\s*\n\s*mod tests\s*\{|\n\s*mod tests\s*\{/);
  return (testMarker >= 0 ? text.slice(0, testMarker) : text).split(/\r?\n/).length;
}

function isIntentionalNonProductionFile(filePath, extension) {
  const relative = path.relative(root, filePath).replaceAll(path.sep, '/');
  // A split test module is either a single `tests.rs` or a `tests/` directory
  // holding one file per concern; neither is production code.
  if (extension === '.rs' && (relative.endsWith('/tests.rs') || relative.includes('/tests/'))) return true;
  return extension === '.ts' && relative.startsWith('web/src/lib/locales/');
}

const files = (await Promise.all(sourceRoots.map(collect))).flat();
const oversized = [];
const allowed = [];
const excluded = [];
const relativePath = (filePath) => path.relative(root, filePath).replaceAll(path.sep, '/');
const relativeFiles = new Set(files.map(relativePath));
const architectureIssues = [];

// Provider adapter coverage is derived from the filesystem so adding a new
// provider never requires editing a second hand-maintained list here.
const adapterRoot = path.join(root, 'src', 'provider_adapters');
for (const entry of await readdir(adapterRoot, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name === 'auth' || entry.name === 'tests') continue;
  const modulePath = `src/provider_adapters/${entry.name}/mod.rs`;
  if (!relativeFiles.has(modulePath)) {
    architectureIssues.push(`provider adapter directory has no module: ${modulePath}`);
  }
}

for (const filePath of files) {
  const relative = relativePath(filePath);
  if (relative.endsWith('_tests.rs')) {
    architectureIssues.push(`extracted test modules must be named tests.rs inside a feature directory: ${relative}`);
  }
  if (relative.startsWith('src/') && relative.endsWith('.rs') && !relative.endsWith('/mod.rs')) {
    const moduleDirectory = relative.slice(0, -'.rs'.length);
    if (relativeFiles.has(`${moduleDirectory}/mod.rs`)) {
      architectureIssues.push(`Rust module has both a legacy root file and directory module: ${relative}`);
    }
  }
}

for (const filePath of files) {
  const extension = path.extname(filePath);
  if (isIntentionalNonProductionFile(filePath, extension)) {
    excluded.push(filePath);
    continue;
  }
  const relative = relativePath(filePath);
  const text = await readFile(filePath, 'utf8');
  const lines = productionLineCount(text, extension);
  if (lines <= budget) continue;
  const reason = oversizedAllowlist.get(relative);
  if (reason) allowed.push(`${relative}: ${lines} lines — ${reason}`);
  else oversized.push({ filePath, lines });
}

oversized.sort((left, right) => right.lines - left.lines);
if (oversized.length > 0) {
  console.warn(`Source boundary warnings: ${oversized.length} file(s) exceed the ${budget}-line production budget.`);
  for (const { filePath, lines } of oversized) {
    console.warn(` - ${path.relative(root, filePath)}: ${lines} lines`);
  }
  console.warn('Restructure the file, or record why it owns the responsibility in oversizedAllowlist.');
}
if (allowed.length > 0) {
  console.info(`Acknowledged oversized files: ${allowed.length} declared in oversizedAllowlist.`);
  for (const entry of allowed) console.info(` - ${entry}`);
}
if (excluded.length > 0) {
  console.info(`Boundary exemptions: ${excluded.length} test-only or locale catalog files are outside the production budget.`);
}
if (architectureIssues.length > 0) {
  console.warn(`Architecture boundary warnings: ${architectureIssues.length} issue(s).`);
  for (const issue of architectureIssues) console.warn(` - ${issue}`);
}
// Anti-regression scans for the SOLID frontend pass: leaf components must not
// call APIs or browser globals directly, and legacy Svelte idioms stay out.
const svelteFiles = files.filter((f) => f.endsWith('.svelte'));
const regressionPatterns = [
  [/\bexport let\b/, 'legacy export let (use $props())'],
  [/^\s*\$:/m, 'legacy $: reactive statement (use $effect/$derived)'],
  [/\{@html/, '{@html} raw HTML injection'],
  [/svelte-ignore/, 'svelte-ignore suppression comment'],
  [/\b[a-zA-Z]*Api\.[a-zA-Z]+\(/, 'direct *Api.* call in a .svelte leaf (use a store)'],
  [/\b(window|document|navigator)\.[a-zA-Z]+/, 'direct window/document/navigator access in a .svelte leaf (use lib/browser or <svelte:window>)'],
];
for (const filePath of svelteFiles) {
  const relative = relativePath(filePath);
  const text = await readFile(filePath, 'utf8');
  for (const [pattern, label] of regressionPatterns) {
    if (pattern.test(text)) architectureIssues.push(`${label}: ${relative}`);
  }
}
// execCommand is allowed only in the single clipboard owner.
for (const filePath of files) {
  if (!filePath.endsWith('.ts')) continue;
  const relative = relativePath(filePath);
  if (relative === 'web/src/lib/browser/clipboard.ts') continue;
  const text = await readFile(filePath, 'utf8');
  if (text.includes('execCommand')) architectureIssues.push(`execCommand outside lib/clipboard.ts: ${relative}`);
}

if (oversized.length > 0 || architectureIssues.length > 0) process.exitCode = 1;
