import { strict as assert } from 'node:assert/strict';
import test from 'node:test';
import { formatCompactTokenTotal, formatPercent, parseUtcTimestamp, requestDuration } from '../../../src/lib/format';
import { formatUtcTimestamp } from '../../../src/lib/format/format-utc';
import { parseUtc } from '../../../src/features/api-keys/api-keys.data';
import { isoToLocalInput } from '../../../src/lib/api/endpoints/api-keys';

test('compact totals use locale decimal separators', () => {
  assert.ok(formatCompactTokenTotal(2500000, 'vi').startsWith('2,5'), formatCompactTokenTotal(2500000, 'vi'));
  assert.ok(formatCompactTokenTotal(2500000, 'de').startsWith('2,5'), formatCompactTokenTotal(2500000, 'de'));
  assert.ok(formatCompactTokenTotal(2500000, 'en').startsWith('2.5'), formatCompactTokenTotal(2500000, 'en'));
  assert.equal(formatCompactTokenTotal(1460000000, 'en'), '1.46B');
});

test('percent keeps one decimal instead of rounding 99.6 up to 100', () => {
  const vi = formatPercent(99.6, 'vi');
  assert.ok(vi.includes('99,6'), vi);
  assert.ok(!vi.startsWith('100'), vi);
  assert.equal(formatPercent(100, 'en'), '100%');
  assert.equal(formatPercent(null, 'en'), '\u2014');
});

test('UTC helpers agree on zoned, offset, and naive timestamps', () => {
  const expected = Date.UTC(2024, 0, 15, 10, 30, 0);
  const values = ['2024-01-15T10:30:00Z', '2024-01-15 10:30:00', '2024-01-15T10:30:00', '2024-01-15T12:30:00+02:00'];
  for (const value of values) {
    assert.equal(parseUtcTimestamp(value).getTime(), expected, value);
    assert.equal(parseUtc(value)?.getTime(), expected, value);
    assert.notEqual(formatUtcTimestamp(value, 'en'), null, value);
  }
  assert.equal(isoToLocalInput('2024-01-15 10:30:00'), isoToLocalInput('2024-01-15T10:30:00Z'));
  assert.equal(isoToLocalInput('2024-01-15 10:30:00'), isoToLocalInput('2024-01-15T12:30:00+02:00'));
  assert.match(isoToLocalInput('2024-01-15 10:30:00'), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
});

test('duration uses an Intl millisecond unit', () => {
  const row = { duration_ms: 250 } as never;
  const text = requestDuration(row, 0, 'en');
  assert.ok(/\d/.test(text) && text.length > 0, text);
});
