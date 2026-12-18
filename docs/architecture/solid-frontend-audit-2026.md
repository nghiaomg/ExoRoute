# Frontend architecture review — ExoRoute

Snapshot: commit `74978eb`. This document replaces a stale Vietnamese report
with claims that can be checked against the current Svelte 5 dashboard.

## Boundaries

- Layer A: `App.svelte` and `web/src/app/` compose pages.
- Layer B: each `web/src/features/<name>/` owns one feature; 13 directories exist.
- Layer C: `web/src/lib/` and `web/src/components/` are shared and import no feature.
- `node scripts/check_layers.mjs` enforces A/B/C direction and forbids cross-feature imports.
- `node scripts/check_feature_boundaries.mjs` enforces the older feature/shared rule.

## Shared API and state

`web/src/lib/api/` owns transport, typed clients and error mapping. Feature
stores call those clients; leaf components stay presentational. Auth tokens are
kept in JavaScript memory; the refresh cookie is HttpOnly and SameSite=Strict.

## Styling

The global design system is `web/src/styles/v2.css`. Feature-local CSS files
stay inside their feature folder. Component-local `<style>` blocks were removed
from the v2 rewrite. `node scripts/check_density.mjs` caps text and spacing.

## i18n

Twelve locale catalogs exist: `ar`, `de`, `en`, `es`, `fr`, `hi`, `id`, `ja`,
`ko`, `pt`, `vi`, `zh`. New visible strings must be added to all catalogs.

## Verification

- `npm run check`: Svelte and TypeScript diagnostics.
- `npm test`: Node tests plus Vitest UI suite.
- `npm run build`: Vite production build embedded by RustEmbed.
- `node scripts/check_layers.mjs`, `check_feature_boundaries.mjs`, `check_density.mjs`.

Do not infer runtime performance from this static review.
