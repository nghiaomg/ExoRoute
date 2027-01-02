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
const oversizedAllowlist = new Map([]);

const sourceRoots = [path.join(root, 'src'), path.join(root, 'web', 'src')];
const extensions = new Set(['.rs', '.ts', '.tsx', '.css']);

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
      architectureIssues.push(`Rust module has both a root file and a directory module: ${relative}`);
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

// Component scans: shared browser behavior lives in web/src/lib/browser, and
// requests belong to a feature's store.
const components = files.filter((file) => file.endsWith('.tsx'));
if (components.length === 0) {
  architectureIssues.push('no .tsx component was found under web/src; the component scans below check nothing');
}
const componentPatterns = [
  [/\binnerHTML\b/, 'raw HTML injection through innerHTML'],
  [/\b(?:window|document|navigator)\.[a-zA-Z]+/, 'direct window/document/navigator access in a component (use web/src/lib/browser)'],
  [/\b[a-zA-Z]*Api\.[a-zA-Z]+\(/, 'direct *Api.* call in a component (use the feature\'s store)'],
];
for (const filePath of components) {
  const relative = relativePath(filePath);
  const text = await readFile(filePath, 'utf8');
  for (const [pattern, label] of componentPatterns) {
    if (pattern.test(text)) architectureIssues.push(`${label}: ${relative}`);
  }
}
for (const relative of oversizedAllowlist.keys()) {
  if (!relativeFiles.has(relative)) architectureIssues.push(`allowlist names a file that does not exist: ${relative}`);
}

// execCommand is allowed only in the single clipboard owner.
for (const filePath of files) {
  if (!/\.tsx?$/.test(filePath)) continue;
  const relative = relativePath(filePath);
  if (relative === 'web/src/lib/browser/clipboard.ts') continue;
  const text = await readFile(filePath, 'utf8');
  if (text.includes('execCommand')) architectureIssues.push(`execCommand outside web/src/lib/browser/clipboard.ts: ${relative}`);
}

if (architectureIssues.length > 0) {
  console.error(`Architecture boundary violations: ${architectureIssues.length}.`);
  for (const issue of architectureIssues) console.error(` - ${issue}`);
}
if (oversized.length > 0 || architectureIssues.length > 0) process.exitCode = 1;
else console.info('Source boundary check passed.');
