# Changelog

Each release has full notes in [`docs/releases/`](docs/releases/). Versions without a link are on the [Releases page](https://github.com/nghiaomg/ExoRoute/releases).

## Unreleased

- **Requests:** per-attempt failover timeline with measured timing; latency percentiles, recurring errors and cost analysis; filters by latency, cost and failover with saved and shareable views.
- **Requests:** optional content capture per API key (off by default, encrypted, kept 7 days, not in backups) and replay against another model.
- **Quota:** history chart, run-out forecast, reset timeline, low-quota webhook alerts, budget management, and combo rules that reserve quota for priority keys, try nearly empty providers last or spend expiring quota first.
- **Chat:** markdown replies with regenerate, edit and copy; opt-in encrypted saved chats; side-by-side model comparison; chat through the gateway with an API key; a reasoning-effort choice under the composer.
- **Security:** a deeply nested JSON body sent with a valid API key could crash the gateway. Updated `serde_json`, `rustls`, `zstd` and other crates with published advisories.
- Layout checks and ESLint cover every dashboard component in CI.
- Added the security policy, contribution guide and dependency checks.

## [0.3.0](docs/releases/RELEASE_v0.3.0.md)

- **Breaking:** removed the LMDB importer. Upgrade through 0.2.9 from older releases.
- Added the request flow diagram and alert settings.
- OpenRouter `reasoning_details` pass through Chat Completions.

## [0.2.9](docs/releases/RELEASE_v0.2.9.md)

## [0.2.8](docs/releases/RELEASE_v0.2.8.md)

## [0.1.3](docs/releases/RELEASE_v0.1.3.md)

## [0.1.2](docs/releases/RELEASE_v0.1.2.md)

## [0.1.1](docs/releases/RELEASE_v0.1.1.md)
