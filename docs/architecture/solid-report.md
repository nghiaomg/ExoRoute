# SOLID report — ExoRoute

Snapshot: commit `74978eb`. This is a factual replacement for an older report
whose snapshots and line counts were no longer reproducible.

## Summary

The codebase is organized by feature folders with automated source-boundary,
layer, comment-policy and density gates. The main remaining architectural debt
is a broad provider trait, direct transaction access inside a few admin modules
and one large combo module retained by allowlist.

## Evidence map

| Concern | Current evidence |
|---|---|
| Feature layout | `web/src/features/<name>/`, 13 directories |
| Provider registry | 44 adapters, 43 presets |
| Storage | `src/infra/storage/`, 43 tables, format version 4 |
| API layer | `web/src/lib/api/` shared clients |
| Layout gate | `scripts/check_source_boundaries.mjs` |
| Layer gate | `scripts/check_layers.mjs` |
| Comment policy | `scripts/check_comment_policy.mjs` |
| Density | `scripts/check_density.mjs` |

## Review rules

- Verify claims against this commit; old snapshots are not evidence.
- Do not claim a score without running the listed gates and tests.
- Do not split modules only to satisfy a line count.
- Preserve public API, wire format, database format and auth behavior during refactors.

## Verification commands

```bash
node scripts/check_source_boundaries.mjs
node scripts/check_layers.mjs
node scripts/check_feature_boundaries.mjs
node scripts/check_comment_policy.mjs
node scripts/check_density.mjs
cargo test --workspace --all-features --locked
cd web && npm run check && npm test && npm run build
```
