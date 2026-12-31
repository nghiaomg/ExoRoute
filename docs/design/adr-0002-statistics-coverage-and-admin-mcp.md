# ADR 0002: Statistics coverage, the dashboard's 90-day range, and an admin MCP tier

Status: decided. None of the three changes below is implemented yet. This record is documentation only, so the code is unchanged and its behavior is what `58504a8` and `322c8ea` left.

## Context

`GET /api/v1/admin/statistics/traffic` accepts `range=90D`. Its totals for windows older than the 31-day minute rollup retention come from request logs, and the logs are pruned to 30 days and 100,000 rows by default. Before `58504a8`, a 90-day window could show about 30 days of requests and still report `truncated: false`.

That commit added a `coverage` object to each traffic response: `source`, `covered_from` and `complete`. The flag is conservative. It is `true` only when the kept logs reach back to the window start, so it reports `false` for a server younger than the window even when nothing was pruned (see `docs/architecture/request-accounting-design.md`, section "Traffic from rollups").

Two facts from the code shape the decisions:

- Nothing in the dashboard calls the traffic endpoint. In `web/src/features/overview/overview.data.ts`, the `1H` and `90D` ranges have `apiRange: null`, so the overview fetches no statistics for them.
- The summary endpoint `GET /api/v1/admin/statistics` accepts only `1d`, `7d` and `30d`.

## Decision 1: keep 90D in the dashboard, backed by the traffic endpoint

Keep `90D` in the range selector. Give it data by drawing the overview's traffic chart from `statisticsApi.traffic`, and show the `coverage` result on the chart.

Rejected alternatives:

- Hide `90D` from the overview. The owner asked not to drop it.
- Build a 90-day summary endpoint. It would need the same storage work as the rollup option below, with no benefit over reusing the traffic endpoint.

Plan, in the order it should land:

1. Add the chart as a feature module under `web/src/features/` (one directory for the feature, shared types in `web/src/lib/types/`, HTTP calls in `web/src/lib/api/`).
2. Render a notice when `coverage.complete` is `false`. When `covered_from` is set, the text gives that date. When it is `null`, the text says the request log holds no entries. Add the strings to all 12 locales.
3. Add a Vitest test for the notice selection and one for the chart's loading, empty and error states.
4. Until this lands, the overview's `90D` stays as it is today. Nothing in this ADR changes that behavior before the chart exists.

## Decision 2: make `coverage.complete` exact by recording the pruning boundary

The current flag cannot tell "nothing was pruned" from "pruned". Record the boundary instead:

- The prune transaction in `src/infra/db/request_logs.rs` (`prune_request_logs_batch`) already deletes from the oldest end of the time index. In the same write transaction, it stores the `created_at` of the newest entry it removed in `Table::Meta` under `request_log_pruned_through`. Each write takes the maximum of the stored value and the new one.
- Bootstrap writes an empty value for new databases, which means nothing has been pruned. `covered_from` is then `null` only when the log is empty, and `complete` is `true` for every window.
- The key is absent on databases created before this change. Those databases keep the current conservative rule until their first prune, so no data migration is needed. A missing key is never read as "nothing pruned".
- With the key present: `covered_from` is the stored second plus one, and `complete` is `true` when the window start is at or after `covered_from`.
- Backup and restore: the key sits in `Table::Meta`. If an export leaves `Meta` out, the restored database has no key and falls back to the conservative rule, which is safe. The export path must be checked before the change lands, since AGENTS.md requires backup and restore to follow persisted state.

Tests to add with the change: a prune run writes the boundary; a second run keeps the maximum; a new database reports `complete` for every window; a database without the key keeps the conservative result; and the reopen test in `src/infra/telemetry/tests.rs` expects the exact result after pruning.

## Decision 3: no admin MCP tier yet

Keep the MCP endpoint key-scoped and read-only. Do not add admin tools now.

Reasons: an MCP client holds a long-lived credential, while admin authority comes from a short-lived session with a refresh cookie and password reauthentication for sensitive actions. Making a static key carry admin power would weaken that model. Reusing the admin session is not possible for a client.

When the tier is revisited, the design is:

- A separate credential type, `mcp_admin`, created in the dashboard. It has an explicit scope, is shown once, is stored hashed, can be revoked, and expires within 30 days.
- Read-only admin tools only, starting with provider and quota summaries and the global statistics. No write tools.
- Every call is recorded with the key id and the tool name, and never with arguments or response bodies.
- The existing MCP protections stay: Origin refusal, the 64 KiB body limit, JSON-only requests, and the protocol-version check.

## Rejected for this decision

- Hourly rollups kept for 90 days, to make `90D` exact from rollups. It adds work to every request's write transaction and a migration, and Decision 2 gives the same exactness for the request-log path at lower cost.

## Consequences

- Until Decision 2 lands, `complete` stays conservative, and the 90-day range is correct only in the sense the coverage object describes.
- Decision 1 is the only one that touches the dashboard. It needs new locale strings and its own review.
- The MCP endpoint keeps its current scope and gains no admin data.
