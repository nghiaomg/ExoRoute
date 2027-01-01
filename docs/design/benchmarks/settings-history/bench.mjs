import { readFileSync, writeFileSync } from 'node:fs';
const base = 'http://127.0.0.1:18686/api/v1/admin';
const key = readFileSync(process.env.KEY_FILE, 'utf8').trim();
const N_WRITE = Number(process.env.N_WRITE ?? 600);
const N_UNCHANGED = Number(process.env.N_UNCHANGED ?? 300);
const N_READ = Number(process.env.N_READ ?? 300);

const login = await (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: key }) })).json();
if (login.must_change_password) throw new Error('bench admin must change password first');
const auth = { authorization: `Bearer ${login.access_token}`, 'content-type': 'application/json' };

const PACE_MS = Number(process.env.PACE_MS ?? 260);
const pace = () => new Promise((resolve) => setTimeout(resolve, PACE_MS));
async function getJson(path) {
  await pace();
  const started = performance.now();
  const response = await fetch(`${base}${path}`, { headers: auth });
  const body = await response.json();
  return { ms: performance.now() - started, status: response.status, body };
}
async function putOperational(settings, revision) {
  await pace();
  const { upstream: _ignored, ...flat } = settings;
  const started = performance.now();
  const response = await fetch(`${base}/settings/operational`, { method: 'PUT', headers: auth, body: JSON.stringify({ ...flat, expected_revision: revision }) });
  const body = await response.json();
  return { ms: performance.now() - started, status: response.status, body };
}
function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
  const mean = sorted.reduce((s, v) => s + v, 0) / sorted.length;
  return { n: sorted.length, mean_ms: +mean.toFixed(2), p50_ms: +pick(50).toFixed(2), p95_ms: +pick(95).toFixed(2), p99_ms: +pick(99).toFixed(2), min_ms: +sorted[0].toFixed(2), max_ms: +sorted[sorted.length - 1].toFixed(2) };
}

const snap = (await getJson('/settings/operational')).body;
let revision = snap.revision;
const baseSettings = snap.settings;
const failures = [];

// A: every save changes request_log_max_rows, so every save writes one audit entry.
const writeSamples = [];
for (let i = 0; i < N_WRITE; i++) {
  const settings = { ...baseSettings, request_log_max_rows: i % 2 === 0 ? 100000 : 99999 };
  const r = await putOperational(settings, revision);
  if (r.status !== 200) { failures.push({ scenario: 'write', i, status: r.status }); break; }
  revision = r.body.revision;
  writeSamples.push(r.ms);
}
// B: same values as stored, so no audit entry is written.
const unchangedSamples = [];
for (let i = 0; i < N_UNCHANGED; i++) {
  const current = (await getJson('/settings/operational')).body;
  const r = await putOperational(current.settings, current.revision);
  if (r.status !== 200) { failures.push({ scenario: 'unchanged', i, status: r.status }); break; }
  unchangedSamples.push(r.ms);
}
// Retention check: walk every audit page with limit 100.
let total = 0, cursor, pages = 0, walkMs = 0;
do {
  const q = cursor === undefined ? 'limit=100' : `limit=100&before=${cursor}`;
  const page = await getJson(`/settings/audit?${q}`);
  if (page.status !== 200) throw new Error(`audit walk status ${page.status}: ${JSON.stringify(page.body).slice(0, 200)}`);
  walkMs += page.ms; pages++;
  total += page.body.entries.length;
  cursor = page.body.next_before ?? undefined;
} while (cursor !== undefined);
// C: first-page latency, repeated.
const readSamples = [];
for (let i = 0; i < N_READ; i++) readSamples.push((await getJson('/settings/audit?limit=100')).ms);
const opSamples = [];
for (let i = 0; i < N_READ; i++) opSamples.push((await getJson('/settings/operational')).ms);

const result = {
  workload: { pacing_ms_between_requests: PACE_MS, admin_api_limit_default: '300 requests / 60 s', writes_with_audit: N_WRITE, writes_without_audit: N_UNCHANGED, audit_page_reads: N_READ, operational_reads: N_READ, client: 'sequential, single connection, loopback' },
  audit_entries_after_run: total,
  audit_pages_walked: pages,
  audit_full_walk_total_ms: +walkMs.toFixed(2),
  failures,
  put_with_audit_entry: stats(writeSamples),
  put_without_audit_entry: stats(unchangedSamples),
  get_audit_page_limit_100: stats(readSamples),
  get_operational: stats(opSamples),
};
writeFileSync(`${process.env.OUT}`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
