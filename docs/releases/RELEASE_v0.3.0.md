# ExoRoute v0.3.0

ExoRoute v0.3.0 removes the LMDB importer, adds a request flow diagram and webhook alert settings, and passes OpenRouter's `reasoning_details` through.

## Breaking change: upgrading from a release before 0.2.9

ExoRoute can no longer read LMDB data. If you run a release older than 0.2.9:

1. Install 0.2.9 and start it once with your data directory, so it imports your data into SQLite.
2. Then install 0.3.0.

0.3.0 refuses to start when it finds an LMDB store that was never imported, instead of creating an empty database.

## Highlights

- Request flow diagram on the Requests page, with live streams, combos and recent failovers.
- Settings → Alerts configures the webhook (generic, Discord or Telegram) and sends a test alert. A provider whose circuit opens now raises an alert.
- OpenRouter: assistant `reasoning_details` are replayed to OpenRouter and returned to Chat Completions clients, including in streams. OpenRouter's `reasoning` text is returned as `reasoning_content`.
- Rust 1.88.0 is pinned by `rust-toolchain.toml`, and CI runs the Rust tests on Windows.

## Not verified

- `reasoning_details` pass-through is tested against mocks, not the live OpenRouter API.
