# SOLID audit — ExoRoute

Snapshot: commit `74978eb` (`feat/sync-local-worktree`, 2026-12-18).
This report replaces an earlier Vietnamese snapshot whose line counts, method
counts and scores no longer match the repository. It records only what can be
checked from current source and CI gates.

## Method

- Rust production code is Rust source before the first `#[cfg(test)] mod tests` block.
- Frontend production code is `web/src/**/*.{ts,svelte}`, excluding locale catalogs.
- Layout gate: `node scripts/check_source_boundaries.mjs`.
- Layer gate: `node scripts/check_layers.mjs`.
- Tests: `cargo test --workspace --all-features --locked`, `npm test`.

## Current structure

| Area | Verified state | Evidence |
|---|---|---|
| Provider registry | 44 adapters | `static ADAPTERS: [&...; 44]` in `src/provider_adapters/registry/catalog.rs` |
| Presets | 43 entries | `data/provider-presets.yaml` (`- id:` entries) |
| Locales | 12 catalogs | `web/src/lib/locales/*.ts` |
| Features | 13 feature directories | `web/src/features/*/` |
| Storage | 43 named tables, format version 4 | `Table` enum / `STORAGE_FORMAT_VERSION` in `src/infra/storage/` |

## S — Single Responsibility

Feature directories keep page state, components and stores together. One large
production file remains by recorded decision: `src/admin/combos/mod.rs` is in
`oversizedAllowlist` because CRUD, idempotent create, optimistic concurrency and
pagination share one transaction helper set. Locale catalogs are excluded from
the production budget. Test modules are excluded by the boundary script.

## O — Open/Closed

Adding a provider normally means one new adapter module, one adapter id, one
preset entry and one registry entry. The adapter registry contract test asserts
ids, adapters, descriptors and presets cover the same built-in set. Frontend
pages are registered in `web/src/app/feature-registry.ts` with explicit dynamic
imports.

## L — Liskov Substitution

`ProviderAdapter` exposes typed capability defaults. Missing capabilities return
`Unsupported` or explicit errors rather than fabricated success. Gateway
callers match the typed result; adapters are stateless statics, so substituting
an adapter does not introduce hidden initialization state.

## I — Interface Segregation

The domain read/write helpers use narrow traits and typed transaction views
(`ReadTxn`, `WriteTxn`). Capability flags live in `AdapterCapabilities` and
`ProviderDescriptor`, so callers can test support without invoking unrelated
methods. The remaining broad facade is `ProviderAdapter`; the registry and
execution adapters use narrower views where practical.

## D — Dependency Inversion

All raw LMDB access stays behind `src/infra/storage/`. Domain operations live
in `src/infra/db/` or the owning feature. The frontend keeps HTTP calls in
`web/src/lib/api/` and feature stores depend on those typed clients. Direct
`Table::` use outside `src/infra/` remains in transaction-owning admin modules;
it is documented debt, not a new abstraction.

## Verification

Run the commands in "Method". A green run is valid only for the commit named
above. Do not carry scores from old reports into a later snapshot.
