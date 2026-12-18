/**
 * Server-filter construction for the Requests page store.
 *
 * The page must send every visible filter to the server (search as `q`,
 * status class, provider, and the range as `created_after`) instead of
 * fetching 50 rows and filtering in the browser, which silently hid
 * matches older than the newest page.
 */
import { strict as assert } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { serverRequestFilters, RANGE_MS } from '../src/features/requests/requests.store.svelte';

test('serverRequestFilters sends q, status, provider and range bound', () => {
  const now = Date.parse('2026-11-06T12:00:00.000Z');
  const filters = serverRequestFilters({
    search: '  gpt-4o  ',
    statusFilter: 'failure',
    providerFilter: 'prov-1',
    rangeFilter: '7d',
    now,
  });
  assert.equal(filters.q, 'gpt-4o');
  assert.equal(filters.status, 'failure');
  assert.equal(filters.provider_id, 'prov-1');
  assert.equal(filters.created_after, new Date(now - RANGE_MS['7d']).toISOString());
});

test('serverRequestFilters omits empty and client-only filters', () => {
  const now = Date.parse('2026-11-06T12:00:00.000Z');
  const filters = serverRequestFilters({
    search: '   ',
    statusFilter: 'live',
    providerFilter: 'all',
    rangeFilter: '24h',
    now,
  });
  assert.equal(filters.q, undefined);
  assert.equal(filters.status, undefined, '`live` is a view filter, not a server status');
  assert.equal(filters.provider_id, undefined);
  assert.equal(filters.created_after, new Date(now - RANGE_MS['24h']).toISOString());
});

test('serverRequestFilters passes the cursor through unchanged', () => {
  const filters = serverRequestFilters({
    search: '',
    statusFilter: 'all',
    providerFilter: 'all',
    rangeFilter: '30d',
    cursor: 'abc123',
    now: Date.parse('2026-11-06T12:00:00.000Z'),
  });
  assert.equal(filters.cursor, 'abc123');
});

test('the store exports with the active server filters and hidden columns', () => {
  const source = readFileSync(new URL('../src/features/requests/requests.store.svelte.ts', import.meta.url), 'utf8');
  assert.match(source, /currentServerFilters\(cursor\)/, 'export pages through the filtered query');
  assert.match(source, /hiddenColumns: hidden/, 'export honours hidden columns');
  assert.match(source, /const gen = \+\+generation;\s*\n\s*loadingMore = true;/, 'loadPage carries a generation guard');
  assert.match(source, /prunePendingFinished\(\)/, 'live finished rows are pruned to the cap');
});
