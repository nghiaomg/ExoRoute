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

## Milestones

1. **Done — Solid toolchain and shared component pilot.** SolidJS and `vite-plugin-solid` are installed. Vite and Vitest compile both Solid TSX and Svelte while features migrate. `CheckboxSolid.tsx` is mounted by a temporary Svelte adapter so existing callers remain functional. Its controlled, disabled, indeterminate, label, description and callback behavior is covered by a test alongside existing request-column tests.
2. **Done — baseline login screenshots and responsive overflow fix.** The original mobile screenshot exposed an overflowing login card and password input. Added Tailwind `box-border!` to both. Playwright confirmed the login document width equals viewport widths at 1440px and 390px. Captured and visually reviewed before and after screenshots in `migration-screenshots/`.
3. **Done — shared buttons.** `ButtonSolid.tsx` owns button semantics, variants, state classes and native attributes. A temporary Svelte adapter preserves the existing snippet content and dynamic updates while callers migrate. Existing tests check slot text updates, type, variant, disabled state and click behavior. Pixel comparison before and after the Solid button reported 0 changed pixels at both desktop and mobile sizes.
4. **Done — password input.** `PasswordInputSolid.tsx` owns visibility state, controlled text, validation attributes, accessible helper/error relationships and show/hide controls. A temporary Svelte adapter retains `$bindable` callers. `lucide-solid` supplies matching icons. The existing input tests verify text changes propagate through a bound Svelte caller.
5. **Done — shared input.** `InputSolid.tsx` supports text, numeric, checkbox, radio, file, range and hidden inputs, native attributes, callbacks, value/group bindings and element references. Existing Svelte consumers use a temporary adapter. Regression tests cover radio selection and element references.
6. **Done — FormField.** `FormFieldSolid.tsx` now owns native field rendering, controlled values, helper/error announcements and required/disabled states. A temporary Svelte adapter retains existing bindings and callbacks.
7. **In progress — remaining shared components and authentication.** The login panel, language picker, login store, password change form and password-change store now run in Solid. The Svelte `LoginPage.svelte` bridge remains until the application root is converted. Obsolete Svelte auth form/store files have been removed. The dashboard shell and mobile navigation now run in Solid behind a temporary Svelte slot bridge.
8. **In progress — application root, routing and shared state.** A Solid port of the app store is underway; the root mount and route rendering still use Svelte.
9. **Pending — all feature pages and interactions.**
10. **Pending — remove legacy CSS and replace with Tailwind utilities and theme tokens.**
11. **Pending — migrate UI tests and remove Svelte dependencies/tooling.**
12. **In progress — screenshot and compare all desktop/mobile routes and interactive states.** Login screenshots include desktop/mobile admin login plus API-key mode at `migration-screenshots/milestone-4-login/`. Dashboard shell screenshots include baseline Svelte and Solid desktop/mobile views plus the open mobile menu under `migration-screenshots/milestone-5-shell/`.
13. **Pending — full frontend checks and running-app validation.**

## Verification notes

Milestone 1 `npm run check` (Svelte diagnostics plus `tsc --noEmit`) passed. Targeted Vitest suites passed, 12 tests across 2 files in the latest run. `npm run build` passed with warnings in existing `.svelte.ts` stores and a large-chunk warning. `node scripts/check_source_boundaries.mjs` and `git diff --check` passed. `npm audit --omit=dev` reports a high-severity issue in the still-installed Svelte dependency tree (`devalue`); recheck after Svelte removal. The project has no lint script.

Button pilot checks: `npm run check` passed after fixing Svelte nullable-attribute types at the adapter boundary. Three targeted UI test files passed (4 tests), and `npm run build` passed. The output still shows existing Svelte store warnings and a bundle warning.

Password pilot checks: `npm run check` and `npm run build` passed. Three targeted UI suites passed (20 tests), and the input component suite passed again after adding a bound-value regression test (9 tests). Playwright loaded the login at desktop and mobile without page errors, confirmed no horizontal overflow, and produced screenshots at `milestone-3-password/`. Pixel comparison against the previous screenshots reported 0 changed pixels.

Input pilot checks: `npm run check` passed with 0 Svelte diagnostics. The input and login UI test suites passed (11 tests), including text/number input, checkbox, file, radio-group, element-reference and password-binding behavior. `npm run build` passed with existing Svelte store and large-chunk warnings.

FormField pilot checks: `npm run check` passed with 0 Svelte diagnostics. `tests/ui/input-component.ui.test.ts` passed (11 tests, including FormField label, callback, helper and error behavior). `npm run build` passed with existing Svelte store and large-chunk warnings.

Authentication pilot checks: `npm run check` passed with 0 diagnostics. Login, redirect and key portal suites passed (16 tests). `npm run build` passed with the existing help-store warnings and large-chunk warning. Playwright confirmed the admin login and API-key login at desktop/mobile, API-key form visibility, and no horizontal overflow. Desktop/mobile login screenshots match the preceding Solid input milestone except for 195/358 pixels respectively from tiny browser rendering differences.

Dashboard shell checks: `npm run check` passed with 0 diagnostics. Mobile navigation, release notice and header search suites passed (10 tests); the broader shell, horizontal-overflow and source-integrity suites passed (19 tests). `npm run build` passed with the existing Svelte store and large-chunk warnings. Playwright compared against the preceding Svelte shell with a mocked authenticated session: desktop screenshots were pixel-identical (0 changed pixels), mobile differed by 31 pixels, and the open mobile menu locked body scrolling. Desktop/mobile viewport widths remained 1440/390px with no page errors.

Chromium screenshots are saved under `migration-screenshots/`. Baseline login shots are at `baseline/login-desktop.png` and `baseline/login-mobile.png`. Comparing them with `milestone-1-fixed/` revealed horizontal overflow at 390px caused by content-box sizing on the login card and password field. Both now use Tailwind `box-border!`. Playwright confirmed `document.documentElement.scrollWidth` equals the 1440px and 390px viewports after the fix, and the updated screenshots were visually reviewed.

## Next step

Continue converting shared controls and the application shell/state/router to Solid, using temporary Svelte bridges only for callers that have not yet migrated. Keep migration commits small and push each finished milestone to `develop`.
