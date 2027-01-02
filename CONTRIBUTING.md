# Contributing

## Set up

You need Node.js 22 and [rustup](https://rustup.rs). `rust-toolchain.toml` selects the Rust version.

```bash
cd web && npm ci && npm run build && cd ..
cargo run
```

Build the dashboard first: the binary embeds `web/dist`.

Set `EXOROUTE_DATA_DIR` to a scratch folder while developing, so you do not touch your own data in `~/.exoroute`.

## Where code goes

| Path | Holds |
| --- | --- |
| `src/gateway/` | Public model API: routing, retries, streaming |
| `src/admin/` | Dashboard API |
| `src/provider_adapters/` | One directory per upstream provider |
| `src/protocol/` | Conversion between API formats |
| `src/infra/` | SQLite storage, database operations, telemetry |
| `web/src/features/` | One directory per dashboard page |
| `web/src/lib/` | Code shared between features |

[`AGENTS.md`](AGENTS.md) has the full rules, including security and data requirements.

## Before you open a pull request

Branch from `develop` and target `develop`. Run the checks that CI runs:

```bash
for check in scripts/check_*.mjs; do node "$check"; done
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --all-features -- -D warnings
cargo test --workspace --all-features
cd web && npm run check && npm run lint && npm test
```

- Add a test that fails without your change.
- Add new dashboard text to all 12 files in `web/src/lib/locales/`.
- Never commit keys, tokens, `.env` files or databases.

Report security problems as described in [`SECURITY.md`](SECURITY.md), not in a public issue.
