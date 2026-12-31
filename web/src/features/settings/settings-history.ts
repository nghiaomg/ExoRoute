import type { SettingsAuditEntry, SettingsAuditPage } from '../../lib/types';

/// Appends one page of history after the entries already shown. An entry that
/// is already shown is skipped: a change saved while the user pages can move an
/// entry from one page into the next.
export function appendSettingsAuditPage(current: SettingsAuditEntry[], page: SettingsAuditPage): SettingsAuditEntry[] {
  const shown = new Set(current.map((entry) => entry.sequence));
  return [...current, ...page.entries.filter((entry) => !shown.has(entry.sequence))];
}
