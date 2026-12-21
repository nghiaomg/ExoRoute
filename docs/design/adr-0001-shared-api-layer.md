# ADR 0001: `web/src/lib/api/` is the shared dashboard API layer

- Status: accepted
- Date: 2026-12-16
- Context: feature-boundary refactor (AGENTS.md "Feature boundaries")

## Context

`web/src/lib/api/` holds the transport (`core`, `request`, `transport`,
`cache`, `errors`) plus one typed client per backend resource (`api-keys`,
`combos`, `providers`, `proxies`, `quota`, `requests`, `keyPortal`,
`webhooks`, `workspace-chat`, …). Every feature imports these clients, and the
project guide itself says dashboard calls go through `web/src/lib/api/`.

A strict reading of "never move feature-owned code into the shared layer"
would move each domain client into its feature. That reading conflicts with
two facts:

1. The clients are the shared contract for the HTTP API, consumed by more than
   one feature (the key portal reuses API-key formatting helpers, the shell and
   the overview both read statistics, tests spy on the client objects).
2. `AGENTS.md` (Security, Frontend conventions) explicitly requires the common
   client in `web/src/lib/api`.

## Decision

Keep `web/src/lib/api/` as the shared API contract layer. The layer owns:

- transport concerns (fetch, auth headers, retries, caching, error mapping);
- typed request/response clients that mirror the backend routes;
- cross-feature DTO types in `web/src/lib/types/`.

It must not own feature UI state, stores, or page-specific logic. Feature
stores call these clients; components never call them directly.

## Consequences

- No cross-feature imports are needed for API access; the boundary check only
  forbids `lib` importing `features`.
- A domain client that is genuinely used by exactly one feature may still live
  here because the transport contract is shared; split it out only if it grows
  feature state.
- If a client starts depending on a feature's store or component, that is the
  violation to fix (move the shared piece back to `lib` or the feature).

## Alternatives considered

- Move every domain client into `features/<name>/api.ts`: rejected because it
  duplicates transport wiring, forces cross-feature imports for shared DTOs,
  and contradicts the documented common client. Revisit only if a client
  becomes feature-private and stops being a shared contract.
