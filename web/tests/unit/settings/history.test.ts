import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { appendSettingsAuditPage } from '../../../src/features/settings/settings-history.ts';
import type { SettingsAuditEntry } from '../../../src/lib/types/index.ts';

function entry(sequence: number): SettingsAuditEntry {
  return { sequence, at: '2026-01-01T00:00:00Z', scope: 'operational', action: 'save', revision: sequence, changes: [] };
}

describe('settings change history pages', () => {
  test('appends the next page after the entries already shown', () => {
    const merged = appendSettingsAuditPage([entry(5), entry(4)], { entries: [entry(3), entry(2)], next_before: 2 });
    assert.deepEqual(merged.map((item) => item.sequence), [5, 4, 3, 2]);
  });

  test('skips an entry that moved into the next page after a new save', () => {
    const merged = appendSettingsAuditPage([entry(6), entry(5)], { entries: [entry(5), entry(4)], next_before: null });
    assert.deepEqual(merged.map((item) => item.sequence), [6, 5, 4]);
  });
});
