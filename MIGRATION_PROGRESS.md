# SolidJS and Tailwind migration

Base branch: `develop` at `8f02099`.

## Checklist

- [x] Establish Solid build and test integration while existing features migrate.
- [ ] Migrate shared components and accessibility behavior.
- [ ] Migrate application shell, routing, authentication and shared state.
- [ ] Migrate all feature pages and their interactions.
- [ ] Replace legacy CSS with Tailwind utilities and theme tokens.
- [ ] Migrate UI tests and remove Svelte dependencies and tooling.
- [ ] Capture and compare every screen on desktop and mobile, including interactive states.
- [ ] Run typecheck, applicable lint, tests and production build, then verify the running application.

## Current milestone

Milestone 1 (Solid toolchain and shared checkbox pilot): SolidJS and `vite-plugin-solid` are installed, Vite and Vitest compile Solid TSX alongside the existing Svelte app, and the existing Svelte checkbox temporarily mounts the Solid checkbox implementation. The pilot covers controlled, disabled and indeterminate states, accessible labels/descriptions and callback behavior.

Validation so far: `npm run check` and standalone `npx tsc --noEmit` passed. `npm run build` passed with existing Svelte migration warnings and a large-chunk warning. The checkbox pilot plus existing request-column checkbox tests passed (2 files, 11 tests). `node scripts/check_source_boundaries.mjs` and `git diff --check` passed. `npm audit --omit=dev` reports a high-severity issue in the still-installed Svelte dependency tree (`devalue`); it needs re-evaluation after Svelte is removed. No repository lint script exists. Browser tool initialization failed, so screen capture is pending a local Chromium attempt.

Next: migrate shared UI components and replace Svelte test wrappers with direct Solid testing. Remove the temporary Svelte checkbox wrapper when all callers are Solid.
