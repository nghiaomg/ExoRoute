import assert from 'node:assert/strict';
import test from 'node:test';
import { providerHealthFromStats, RANGES } from '../src/features/overview/overview.data';
import { formatIdleLabel } from '../src/features/api-keys/api-keys.data';
import { ensureLocale, getCatalog, t } from '../src/lib/i18n';
import { before } from 'node:test';

before(async () => {
  await Promise.all((['vi','zh','es','pt','ja','id','ko','de','fr','hi','ar'] as const).map((l) => ensureLocale(l)));
});
import type { GatewayApiKey, OverviewProviderRow, RequestStatistics } from '../src/lib/types';

const provider = (id: string, enabled: boolean, invalid = 0): OverviewProviderRow => ({
  id,
  name: id,
  enabled,
  invalid_api_key_count: invalid,
});

const statsWith = (rows: RequestStatistics['providers']['rows']): RequestStatistics => ({
  providers: { rows, truncated: false },
} as unknown as RequestStatistics);

const row = (providerId: string, requests: number, successRate: number) => ({
  provider: providerId,
  requests,
  successes: Math.round((requests * successRate) / 100),
  success_rate: successRate,
  average_latency_ms: 100,
  input_tokens: 0,
  output_tokens: 0,
  cost_micro_usd: null,
  cost_reported_micro_usd: 0,
  cost_events: 0,
  missing_cost_events: requests,
});

test('H-01: health is driven by served traffic, not just config flags', () => {
  const providers = [provider('healthy', true), provider('failing', true), provider('off', false)];
  const stats = statsWith([row('healthy', 100, 99), row('failing', 100, 50)]);
  const health = providerHealthFromStats(providers, stats);
  assert.deepEqual(health, { total: 3, active: 1, degraded: 1, disabled: 1, invalidKeys: 0 });
});

test('H-02: invalid keys still degrade, and thin traffic never flips a healthy provider', () => {
  const providers = [provider('badkey', true, 2), provider('thin', true)];
  const stats = statsWith([row('thin', 3, 0)]);
  const health = providerHealthFromStats(providers, stats);
  assert.equal(health.degraded, 1);
  assert.equal(health.active, 1);
  assert.equal(health.invalidKeys, 2);
});

test('H-03: a provider deleted from config but present in history still counts', () => {
  const providers = [provider('present', true)];
  const stats = statsWith([row('ghost', 50, 10), row('present', 50, 100)]);
  const health = providerHealthFromStats(providers, stats);
  assert.equal(health.total, 2);
  assert.equal(health.active, 1);
  assert.equal(health.degraded, 1);
});

test('H-04: only real ranges are offered', () => {
  assert.deepEqual(RANGES.map((r) => r.key), ['24H', '7D', '30D']);
  assert.ok(RANGES.every((r) => r.apiRange !== null));
});

const keyWithAge = (minutesAgo: number, now: number): GatewayApiKey => ({
  id: 'k1',
  name: 'demo',
  enabled: true,
  created_at: '2026-01-01 00:00:00',
  last_used_at: new Date(now - minutesAgo * 60_000).toISOString().replace('T', ' ').replace('Z', ''),
});

test('F-02/F-03: relative labels have exactly one suffix in en and vi', () => {
  const now = new Date('2026-11-17T12:00:00Z').valueOf();
  const tr = (locale: 'en' | 'vi') => (k: string, vars?: Record<string, string | number>) => t(locale, k, vars);
  for (const [minutesAgo, word] of [[0, 'just now'], [5, 'minutes'], [120, 'hours'], [2880, 'days']] as const) {
    const key = keyWithAge(minutesAgo, now);
    const en = formatIdleLabel(key, tr('en'), now);
    const vi = formatIdleLabel(key, tr('vi'), now);
    assert.ok(!en.includes('ago ago'), en);
    assert.ok(!vi.includes('trước trước'), vi);
    if (minutesAgo === 0) {
      assert.equal(en, 'just now');
      assert.equal(vi, 'vừa xong');
      continue;
    }
    assert.ok(en.includes(word), en);
    assert.ok(!en.includes('{minutes}') && !en.includes('{hours}'), en);
    assert.ok(!vi.includes('minutes') && !vi.includes('hours'), vi);
    assert.ok(vi.includes('trước'), vi);
  }
  const never = formatIdleLabel({ ...keyWithAge(5, now), last_used_at: null }, tr('vi'), now);
  assert.equal(never, 'Chưa từng dùng');
});

test('F-03: minute, hour and day unit keys resolve in all twelve catalogs', () => {
  for (const locale of ['en','vi','zh','es','pt','ja','id','ko','de','fr','hi','ar'] as const) {
    for (const key of ['minutes', 'hours', 'days'] as const) {
      const catalog = getCatalog(locale) as Record<string, string>;
      assert.ok(Object.hasOwn(catalog, key), locale + ' missing key ' + key);
      const value = t(locale, key);
      assert.ok(value.trim().length > 0);
    }
  }
});

test('F-04: key counts use localized parameterized keys for 0, 1 and N keys', async () => {
  const { ensureLocale } = await import('../src/lib/i18n');
  await Promise.all([ensureLocale('en'), ensureLocale('vi')]);
  // Plural forms are selected by Intl.PluralRules from a single base key.
  const fmt = (locale: 'en' | 'vi', n: number) => t(locale, '{count} key', { count: n });
  assert.equal(fmt('en', 0), '0 keys');
  assert.equal(fmt('en', 1), '1 key');
  assert.equal(fmt('en', 2), '2 keys');
  assert.equal(fmt('vi', 0), '0 key');
  assert.equal(fmt('vi', 1), '1 key');
  assert.equal(fmt('vi', 2), '2 key');
  for (const locale of ['zh','es','pt','ja','id','ko','de','fr','hi','ar'] as const) {
    await ensureLocale(locale);
    const singular = t(locale, '{count} key', { count: 1 });
    const plural = t(locale, '{count} key', { count: 2 });
    assert.ok(!singular.includes('{count}') && !plural.includes('{count}'), locale);
    assert.ok(singular.includes('1') && plural.includes('2'), locale);
  }
});
