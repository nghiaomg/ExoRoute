# Settings change history and dry-run validation

Status: implemented.

## What is recorded

Every saved change to operational settings, output styles and gateway resource limits appends one entry to the `settings_audit` table in the same write transaction as the change. The entry lists only the fields whose stored value changed, with `before` and `after` as display text. Secrets are not part of these settings; no provider or gateway key is stored in an entry.

- An operational reset is recorded with action `reset`; a normal save with action `save`.
- A save that changes no value writes no entry.
- Gateway resource limits have no revision, so their entries have `revision: null`.
- Only the newest 500 entries are kept; older entries are deleted in the same transaction.

## API

- `GET /api/v1/admin/settings/audit?limit=&before=` returns `{ entries, next_before }`, newest first. `limit` is 1..=100 (default 50); `before` is a sequence cursor and must be at least 1. `next_before` is `null` when the page is not full.
- `POST /api/v1/admin/settings/operational/validate` runs the same parsing, bounds and unlimited-concurrency confirmation as the save, writes nothing, and returns `{ valid: true }` or a 400.

## Limits of this design

- Backup export does not include `settings_audit`, and restore does not clear it. History describes this installation only.
- Entries record the value that was stored, not where it came from. A field that falls back to an environment variable or default has no separate provenance.
- Backend error messages remain English; the dashboard translates only its own strings.
- The dashboard keeps its own min/max bounds for the operational form. They are checked against backend bounds by hand, not generated from one source.
