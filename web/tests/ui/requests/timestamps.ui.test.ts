import { describe, expect, test } from 'vitest';
import { formatRequestTime, parseUtcTimestamp } from '../../../src/lib/format';

describe('request timestamp timezone', () => {
  test('bare UTC timestamp and live SSE instant render identically', () => {
    const instant = '2026-01-01T12:34:56Z';
    const bare = '2026-01-01 12:34:56';
    expect(formatRequestTime(bare, 'en')).toBe(formatRequestTime(instant, 'en'));
    expect(parseUtcTimestamp(bare).getTime()).toBe(parseUtcTimestamp(instant).getTime());
  });

  test('backend RFC3339 and bare timestamps normalize to the same instant', () => {
    const rfc = '2026-01-01T12:34:56Z';
    const spaced = '2026-01-01 12:34:56';
    expect(parseUtcTimestamp(spaced).toISOString()).toBe(parseUtcTimestamp(rfc).toISOString());
  });
});
