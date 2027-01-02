# ExoRoute Agent Guide

Working agreement for agents changing ExoRoute: follow the request and these rules, run the pre-change gate, keep changes focused, preserve behavior unless asked, and report every check you could not run.

## Project at a glance

ExoRoute is a Rust AI protocol gateway (Axum HTTP server, embedded SQLite in WAL mode) with a SolidJS / TypeScript dashboard embedded from `web/dist`.

- `src/main.rs`, `src/app/`, `src/config/`, `src/state/`: entry point, bootstrap, router assembly, background workers, env/file configuration, resolved limits, shared runtime state and services.
- `src/infra/`: `storage/` is the only module that opens the SQLite database; `db/` owns typed domain operations; `telemetry/` owns rollups.
- `src/admin/` authenticated dashboard API (split per resource) · `src/gateway/` public model API, routing, retries, streaming, request logs · `src/security/` auth and request safety (`egress/`, `rate_limit/`) · `src/protocol/` conversion · `src/provider_adapters/` one directory per upstream provider, sign-in code in its `auth/` · `src/alerts/` webhook delivery · `src/support/` cross-cutting helpers, test fixtures, mock upstreams.
- `web/src/`: `lib/` is shared (API client, types, i18n, formatting, session), `features/` holds per-feature modules · `scripts/check_source_boundaries.mjs` enforces layout · `.github/workflows/release.yml`, `build.bat` release and Windows builds.

Data lives under `~/.exoroute` (`EXOROUTE_DATABASE_PATH` overrides; environment beats `.env`). The SQLite database is local-filesystem-only and owned by one process at a time. Never inspect, delete or repurpose a live database file. Releases before 0.2.9 used LMDB, which this code cannot read: startup refuses to create a database beside such an unimported store, and upgrades go through 0.2.9.

`README.md`, the current code and existing tests are the source of truth; never assume a documented feature is implemented without checking.

## Feature boundaries and working in the codebase

- One feature, one directory: `web/src/features/<name>/` and one cohesive Rust module directory per feature. Agents read paths before code, and clear boundaries mean fewer spread edits. Every new directory is reviewed.
- No cross-feature imports, and never move feature-owned code into the shared layer. Shared code lives in the shared roots (`web/src/lib/` in the dashboard, `src/support/`/`src/infra/` in Rust) and must not depend on a feature. Enforce with a lint rule whose error message says where the code belongs.
- No comments narrating history or justifying a temporary patch: comments go stale and later agents read a patch as intent. Fix the root cause instead of leaving a warning comment.
- Inspect neighboring code and reuse its patterns before adding abstractions, dependencies or parallel implementations.
- Tests: one `tests.rs` per feature, or `tests/` with one file per concern plus a `support` module. No `_tests.rs`; no module having both `<name>.rs` and `<name>/mod.rs`. Feature fixtures stay in the feature; mock upstreams come from `src/support/mock_upstream.rs`. Dashboard tests live in `web/tests/unit/<feature>/` (node) and `web/tests/ui/<feature>/` (Vitest), named after the behavior they check. Render the component instead of matching its source text; reading files is only for stylesheet, i18n and icon contracts.
- Keep Rust handlers, database operations and protocol conversion in their modules; keep frontend HTTP calls and shared types in `web/src/lib/`.
- Change the Rust handler, frontend client/types and tests together. Every new user-visible string goes through the shared dictionaries in all 12 locales (`en`, `vi`, `zh`, `es`, `pt`, `fr`, `de`, `id`, `ja`, `ko`, `hi`, `ar`).
- Match existing SolidJS and Tailwind conventions. Components render and receive data; requests and state live in the feature's `*.store.ts`, and browser globals in `web/src/lib/browser/`. Avoid a UI framework or large dependency for a small feature; justify any dependency.
- Preserve error handling and useful, non-secret diagnostics; never silently discard unsupported input the API can report. No throughput claims from unit tests.

## Mandatory pre-change gate

1. Read the request and this guide; inspect `git status` and the diff. Modified/untracked files are user work: do not overwrite, stage, revert or reformat unrelated changes.
2. Trace the behavior through callers, handlers, persistence, UI/API types, configuration and tests; read neighbors before inventing an abstraction.
3. Check the toolchain, `Cargo.toml`/`Cargo.lock`, build scripts, features and CI for Rust; feature boundary, shared types, translation catalogs and conventions for UI.
4. Identify intended behavior, input/output contracts, security/data invariants, ownership, failure and cancellation paths, and backward compatibility. For non-trivial work state a short plan and risks, then proceed unless approval is required.
5. Choose verification first: success, invalid input, failure, concurrency/cancellation and compatibility cases; prefer observable behavior over implementation-mirroring tests.
6. Capture any pre-existing build/test baseline; never attribute old failures to the change or claim a check passed against another snapshot.

For a small localized change the gate stays lightweight, but never skip the working-tree, ownership, caller or verification checks. No broad cleanup or rewrite for an unrelated task.

## Rust production quality bar

- Explicit typed failures: no `unwrap`/`expect`/`panic!`/`todo!`/`unimplemented!` for runtime input, I/O, DB, network or config. `expect` only for a documented invariant no external input can break. No `unwrap_or_default` or ignored errors that turn bad data into success; fail safely with non-secret diagnostics.
- Audit clones and allocations on request paths; clone cheap handles (`Arc`, `Bytes`) instead of large strings, JSON, bodies or credential lists, and explain any expensive clone.
- Bound memory and work before allocating: request/response bytes, collections, caches, queues, tasks, retries, fan-out. Paginate; every entity-keyed cache needs cleanup/capacity. A provider may have unlimited API keys: no arbitrary cap, keep routing/admin lazy and paginated.
- Never block Tokio workers with file/network/CPU/DB work; `spawn_blocking` only for bounded work with a concurrency limit. Avoid `std::sync::Mutex` in contended async paths; never hold a lock across `.await`, DB or network calls unless documented. No unbounded channels or task fan-out.
- Treat cancellation and backpressure as normal flow: every permit, probe, temp file, queue item and task is released, drained or safely abandoned; prefer RAII; test cancellation of stateful streaming/retry.
- SQLite access only behind `src/infra/storage/`, domain operations in `src/infra/db/`: typed records, bounded scans/indexes, secondary indexes atomic with primaries, backups validated before replacing live data. Never use a live database as a test fixture. Writes go through one writer connection with batched transactions; reads use a bounded read pool; statements are parameterized, never built from user input.
- Values over the compression threshold are stored as zstd frames with a format prefix; decompressed size is bounded before allocation. Compression happens before encryption, never after.
- Network calls need explicit connect/request/overall timeouts, bounded responses, safe retries and redacted errors; preserve egress validation, DNS pinning, redirect policy and local-provider exceptions. Never retry inference that may have been accepted or billed unless the protocol makes it safe.
- Avoid `unsafe`; if unavoidable, isolate it, document invariants at the block and test what can be tested. Add a dependency only when std/existing crates cannot do it cleanly; review features, runtime duplication, license and the lockfile.
- Keep modules cohesive, with no pass-through/wrapper abstractions. The 800-line budget is enforced by `check_source_boundaries.mjs`: split along real responsibilities or record the reason in its allowlist.
- No throughput, latency, memory or scale claims without a representative benchmark/load test stating machine, workload, sample size and measured limits.

## Security & data invariants

- The listener defaults to loopback and must reject non-loopback binds (the service has no TLS); remote use goes behind a TLS reverse proxy.
- Gateway requests need an ExoRoute API key; admin endpoints need a short-lived authenticated session. Preserve the `/login` redirect and forced password change; backend authorization is authoritative.
- Admin access tokens live only in JS memory, never storage or URLs. The refresh cookie is HttpOnly, SameSite=Strict, single-use rotating, replay-detected, 24 h idle / 7 d absolute; keep cross-tab coordination and the common `web/src/lib/api` client.
- Export/import requires a one-use, session-bound proof after password reauthentication; never send or store the raw password with backup data, and keep the proof short-lived.
- Provider credentials stay encrypted at rest; `EXOROUTE_MASTER_KEY` is stable per installation and never exported. Keep strict permissions and symlink protections on data and secret files.
- Never log, print, return or commit passwords, provider/gateway keys, session tokens, encryption keys or `.env` contents; never inspect a live database unless the task requires it.
- Provider destinations are untrusted: keep HTTPS, DNS/IP validation and pinning, redirect restrictions and loopback/private/link-local blocking; narrow local-provider overrides only as already implemented.
- Preserve request size, timeout, concurrency, rate-limit and database bounds; validate before expensive work; no unbounded buffering of bodies or streams.
- One process owns the database: keep its lock, private permissions (including the `-wal` and `-shm` files) and symlink checks, never a network filesystem, and never claim process-local sessions or rate limits are shared across replicas.

## Frontend, SolidJS & API conventions

- Build the dashboard before the Rust binary when assets changed; the binary embeds `web/dist`.
- Dashboard calls go through `web/src/lib/api/`, shared types through `web/src/lib/types/`; the backend stays the authority. Keep login/redirect centralized and validate the post-login return path (no external redirects).
- Follow existing loading/empty/error/success states; keep forms keyboard-accessible and surface validation or key-test warnings. Keep Rust and frontend compatible in one change and test response shapes/error cases.
- Providers support many API keys; a failed key test may be saved with a warning; preserve rotation/failover and cover all protocols (Chat Completions, Responses, Anthropic Messages) plus streaming when routing/conversion changes.
- Static browser routes fall back to the dashboard; unknown `/api*` and `/v1*` paths stay API 404s.
- Component boundaries: a component needs a real responsibility, never a line-count split. LOC is a signal (0–150 normal; 150–250 review; 250–400 likely split; >400 needs a reason); >8 props merits review, >12 warns. Keep state with its owner; pages orchestrate and leaves stay presentational; business logic lives in modules. Co-locate components with their feature, keep only generic primitives in shared UI, and keep import direction pages → features → shared. Modals/complex menus with their own state deserve boundaries; three or more warning signs force an explicit boundary review.
- Output styles are a global, default-off gateway setting in the `OutputStyles` table (`terse-prose`, `less-code`, `ponytail`; levels `lite`/`full`/`ultra`). Inject deterministic English instructions exactly once into the canonical system/developer context after decoding; never rewrite responses, alter tools/media/order, add per-request overrides or duplicate on failover. Conservatively bypass when the bounded message tail holds security/vulnerability warnings, irreversible actions, explicit step-by-step requests or ordered backup/migration/deploy/release work (bound scanned bytes). Save/reset/import validates, compares `expected_revision` inside one bounded writer transaction, commits atomically, then publishes the snapshot; a lost response is verified with GET, never an automatic PUT retry. Keep metrics to fixed labels and never log instruction text, request content or secrets.

## Production code review mode

When asked to audit or review: review the current worktree, not memory, and do not edit during a review-only request. Every finding needs file/location evidence, trigger, impact and remediation, separated from risks that need a test or benchmark; do not invent issues. Rank P0 (blocks build/release or immediate severe risk), P1 (before production traffic), P2 (planned fix), P3 (low-risk debt). Cover correctness, ownership/cloning, async/blocking, locks, cancellation, backpressure, memory/CPU bounds, DB transactions, panic/unsafe boundaries, dependencies, security, observability and test gaps. For performance, name hot-path scans, serialization copies, allocations, contention and write patterns; no measured claims without a benchmark. Report exact verification results and distinguish compile blockers from runtime-validation findings.

## Build & verification

For a broad Rust change run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --all-features -- -D warnings`, `cargo test --workspace --all-features`, `cargo check --workspace --all-targets --all-features`, `cargo check --release`. Also run the CI-enforced checks in `scripts/check_*.mjs`. From `web/`: `npm ci`, `npm run check`, `npm run lint`, `npm run build`, plus the relevant Vitest batches (the full UI suite is slow; run it in small groups).

If a baseline already fails, record it and add no new failures. Never hide warnings with broad `allow` attributes or claim a full pass when only one command passed. Run platform-specific `cfg`/FFI checks, migration checks and integration/cancellation tests when relevant. A benchmark is required before a performance claim, not for routine changes.

For releases inspect `.github/workflows/release.yml` and `build.bat` (dashboard build before the Rust build for every target). Storage format changes are versioned migrations with atomic, validated import/export; update backup/restore when persisted security or configuration state changes. Keep generated output (`target/`, `node_modules/`, `web/dist`, local databases, `.env`) out of source unless the task asks for an artifact, and never commit secrets or user-specific paths.

Do not report a check as passing unless it completed successfully; if unavailable, say so and why. Avoid commands that start persistent servers or touch a user's profile or live database unless the task needs it. For dependency changes inspect the feature tree and lockfile and run a vulnerability audit when available, saying clearly if it is not.

## Completion report

State what behavior and boundaries changed; why correctness, ownership, security, failure handling and compatibility are preserved; the exact checks run with pass/fail (which were skipped, and any earlier baseline); and remaining risks, migrations, platform gaps or unmeasured performance assumptions.

Never say "production-ready", "handles millions of requests" or "no vulnerabilities" without matching evidence, and never claim a refactor, test, benchmark, scan or build that was not actually completed.
