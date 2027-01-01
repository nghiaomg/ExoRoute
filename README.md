# ExoRoute

ExoRoute is a local AI gateway in a single Rust binary. It accepts OpenAI Chat Completions, OpenAI Responses, Anthropic Messages and Gemini `generateContent` requests, routes them to upstream providers, and serves an embedded dashboard. It stores everything in one SQLite file. No Docker, Postgres or Redis is required.

```text
Claude Code / Cursor / OpenAI SDK / Anthropic SDK / Gemini SDK
                          │
                          ▼  http://127.0.0.1:8686
                ┌───────────────────┐
                │     ExoRoute      │   one binary, embedded SQLite
                │  routing · keys   │   dashboard embedded in the binary
                └─────────┬─────────┘
                          │
        ┌─────────────────┼──────────────────┐
        ▼                 ▼                  ▼
   Cloud APIs       Gateways / local    OAuth accounts
  (OpenAI, ...)   (OpenRouter, Ollama)  (Codex, Kiro, ...)
```

## Features

- **Four client protocols.** `/v1/chat/completions`, `/v1/responses`, `/v1/messages` and `/v1beta/models/{model}:generateContent`, including streaming. Requests are translated to each provider's protocol.
- **Model combos.** Group several providers behind one model name. Requests fail over to the next target when one fails.
- **Multiple API keys per provider.** Keys rotate, and failing keys are skipped.
- **Stream resume and cancel.** Streams have an ID and can be resumed or cancelled through `/v1/streams/{stream_id}`.
- **Gateway keys.** Issue `exo_…` keys to clients. Each key is scoped to the gateway.
- **Key Portal.** A separate sign-in where a key holder can see only their own usage, models and requests.
- **Dashboard.** Overview, providers, combos, API keys, requests with detail drawers, quota, settings with change history, and built-in docs.
- **Live catalog.** Edit `~/.exoroute/providers.yaml` to add models or change pricing and limits without a restart. Invalid edits are rejected and the last valid catalog stays active.
- **Per-model OpenRouter routing.** For OpenRouter providers, each model can set an upstream provider list (`only`) and a fallback rule (`allow_fallbacks`).
- **Read-only MCP endpoint.** Optional. Each client sees only its own key's usage and metadata of its recent requests.

## Quick start

1. Download the archive for your platform from [GitHub Releases](https://github.com/nghiaomg/ExoRoute/releases) and extract it.
2. Start ExoRoute:

   ```bash
   ./exoroute
   ```

   On first start, ExoRoute creates `~/.exoroute/`, generates an admin password, and writes it to `~/.exoroute/.env`. The terminal prints where it was saved.
3. Open [http://127.0.0.1:8686](http://127.0.0.1:8686), sign in with the admin password, and add a provider with its API key.
4. Create a model combo or use a provider model directly, and create a gateway key (`exo_…`) for your client.
5. Point your client at ExoRoute.

### Connect a client

Anthropic Messages (Claude Code):

```bash
export ANTHROPIC_BASE_URL="http://127.0.0.1:8686"
export ANTHROPIC_AUTH_TOKEN="exo_your_gateway_key"
claude
```

OpenAI Chat Completions (curl):

```bash
curl http://127.0.0.1:8686/v1/chat/completions \
  -H "Authorization: Bearer exo_your_gateway_key" \
  -H "Content-Type: application/json" \
  -d '{"model":"your-model-or-combo","messages":[{"role":"user","content":"Hello"}]}'
```

Gateway requests accept the key in `Authorization: Bearer` or in `x-api-key`.

## API endpoints

All gateway endpoints are also available under `/api/…` (for example `/api/v1/chat/completions`).

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/v1/chat/completions` | OpenAI Chat Completions |
| POST | `/v1/responses` | OpenAI Responses |
| POST | `/v1/messages` | Anthropic Messages |
| POST | `/v1beta/models/{model}:generateContent` | Gemini generateContent (`streamGenerateContent` with `alt=sse`) |
| GET | `/v1/models` | Models visible to the gateway key |
| GET | `/v1beta/models` | Models in Gemini format |
| GET / DELETE | `/v1/streams/{stream_id}` | Resume or cancel a stream |
| GET | `/health`, `/health/live`, `/health/ready` | Health checks (no key needed) |
| POST | `/api/v1/key-portal/login` | Key Portal sign-in with a gateway key |

The dashboard is served at `/` and its pages are served as routes (for example `/docs`). Unknown `/api/…` and `/v1/…` paths return API 404 responses.

## Providers

ExoRoute ships 43 provider presets. You add your own API key in the dashboard.

| Category | Providers |
| --- | --- |
| Cloud APIs (24) | OpenAI, Anthropic, Gemini, Azure OpenAI, Vertex AI, GitHub Models, DeepSeek, xAI, Mistral, Perplexity, Groq, Cerebras, DashScope, Together, Fireworks, Moonshot, Zhipu, MiniMax, SambaNova, Hyperbolic, DeepInfra, Novita, SubQ, Devin Desktop |
| Gateways and local (10) | OpenRouter, OpenCode Go, OpenCode Zen, NVIDIA NIM, Kilo Gateway, Command Code, Devin CLI, Ollama, LM Studio, vLLM |
| OAuth accounts (9) | OpenAI Codex, Antigravity, Kilo Code, Qoder (China and global), Kiro, Cline, ClinePass, Muse |

Any OpenAI-compatible or Anthropic-compatible HTTP endpoint can be added as a custom provider.

Provider base URLs must be HTTPS. Private and loopback addresses are blocked unless `EXOROUTE_ALLOW_PRIVATE_PROVIDER_URLS=true` (or `--allow-private-provider-urls`) is set. This is needed for local providers such as Ollama.

## `providers.yaml`

On first start ExoRoute creates `~/.exoroute/providers.yaml` and does not overwrite it afterwards. It is a commented template. Example:

```yaml
providers:
  opencode_go:
    default_models: [hy4-flash-free]
    remove_models: []
    model_overrides:
      hy4-flash-free:
        pricing: { input_per_million: 0.25, output_per_million: 1.5 }
        limits: { context_window: 200000, max_output_tokens: 32000 }
```

- `default_models` adds models when a provider is created.
- `remove_models` hides models from the catalog.
- `model_overrides` sets pricing and limits per model.

A background watcher applies valid changes. You can also reload from the dashboard or press `r` and Enter in the terminal.

## Configuration

Environment variables (`.env` in the data directory is also read; environment variables win):

| Variable | Default | Meaning |
| --- | --- | --- |
| `EXOROUTE_HOST` | `127.0.0.1` | Bind address. Non-loopback addresses are rejected. |
| `EXOROUTE_PORT` | `8686` | Listen port |
| `EXOROUTE_DATA_DIR` | `~/.exoroute` | Data directory |
| `EXOROUTE_DATABASE_PATH` | `<data dir>/exoroute.sqlite3` | SQLite database file |
| `EXOROUTE_ADMIN_KEY` | generated | Admin password (stored in `.env` when generated) |
| `EXOROUTE_MASTER_KEY` | generated | Key that encrypts stored provider credentials. Keep it; it is needed to restore backups. |
| `EXOROUTE_ALLOW_PRIVATE_PROVIDER_URLS` | `false` | Allow private and loopback provider URLs |
| `EXOROUTE_TRUST_PROXY_HEADERS` | `false` | Trust `X-Forwarded-*` from a loopback reverse proxy |
| `EXOROUTE_MCP_ENABLED` | `false` | Serve the MCP endpoint at `/mcp` |

Command-line flags (they override environment variables):

| Short | Long | Default | Meaning |
| --- | --- | --- | --- |
| `-H` | `--host <ADDR>` | `127.0.0.1` | Bind address |
| `-p` | `--port <PORT>` | `8686` | Listen port |
| `-D` | `--data-dir <PATH>` | `~/.exoroute` | Data directory |
| `-b` | `--database <PATH>` | `<data dir>/exoroute.sqlite3` | Database file |
| `-l` | `--log-level <FILTER>` | `RUST_LOG` | Log filter |
| `-t` | `--trust-proxy-headers` | off | Trust proxy headers |
| `-a` | `--allow-private-provider-urls` | off | Allow private provider URLs |
| `-d` | `--detach` | off | Run in the background (Unix only) |
| `-P` | `--pid-file [PATH]` | `~/.exoroute/exoroute.pid` | PID file for `--detach` |
| `-c` | `--check` | — | Validate configuration and exit |
| `-V` | `--version` | — | Show the version |
| `-h` | `--help` | — | Show help |

Only one ExoRoute instance can listen on a port. Starting a new one on the same port stops the instance recorded for that port first.

## Data and storage

- All state is in one SQLite database in WAL mode, owned by one process at a time. It holds configuration, encrypted provider credentials, gateway keys and request logs.
- Keep the data directory on a local disk. ExoRoute refuses symlinked database files and creates the `-wal` and `-shm` files with owner-only permissions.
- Request payloads are compressed with Zstandard before storage.
- Legacy LMDB installs: when `exoroute.sqlite3` does not exist and an `exoroute.lmdb` directory sits beside it, ExoRoute imports that directory once at startup. The source is copied and verified, and it is never modified. Keep the `exoroute.lmdb` directory until the SQLite data has been checked. The LMDB import is scheduled for removal.
- Backups: use the dashboard export and import. The export needs password re-entry. Store the master key separately, because the backup cannot decrypt provider credentials without it.

## Security

- The listener binds to loopback by default. Non-loopback binds are rejected because ExoRoute does not terminate TLS. For remote access, put a TLS reverse proxy in front of it.
- Gateway calls need a gateway key. Dashboard access needs an admin sign-in, and the admin password must be changed on first use.
- Provider credentials are encrypted at rest with the master key.
- Provider URLs are checked for HTTPS, DNS and IP validity, and private or link-local targets. Redirects are restricted.
- The Key Portal uses its own HttpOnly cookie, separate from the admin session.
- `EXOROUTE_TRUST_PROXY_HEADERS` is honored only when the direct peer is loopback and the header contains exactly one IP address.

## MCP endpoint

With `EXOROUTE_MCP_ENABLED=true`, ExoRoute serves a read-only Model Context Protocol endpoint at `POST /mcp`. Each client authenticates with its own gateway key.

- `get_usage`: request, token, spend and model totals for `24h`, `7d` or `30d`.
- `list_recent_requests`: up to 64 recent requests, metadata only. Prompts and responses are never returned.

It uses Streamable HTTP with JSON responses. Requests that carry an `Origin` header are refused.

```json
{
  "mcpServers": {
    "exoroute": {
      "type": "http",
      "url": "http://127.0.0.1:8686/mcp",
      "headers": { "Authorization": "Bearer exo_replace_with_your_gateway_key" }
    }
  }
}
```

## Build from source

The Rust binary embeds the dashboard from `web/dist`, so build the dashboard first.

```bash
cd web && npm ci && npm run check && npm run build && cd ..
cargo build --locked --release
```

Checks used in CI:

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --all-features -- -D warnings
cargo test --workspace --all-features
node scripts/check_source_boundaries.mjs
cd web && npm test
```

Requirements: Rust 1.88 or newer (`rust-version` in `Cargo.toml`, checked in CI), and a current Node.js LTS release for the dashboard build.

## Project layout

| Path | Contents |
| --- | --- |
| `src/app/`, `src/config/`, `src/state/` | Startup, configuration, shared runtime state |
| `src/gateway/` | Public model API, routing, retries, streaming |
| `src/admin/` | Dashboard API and Key Portal |
| `src/protocol/` | Conversion between client and provider formats |
| `src/provider_adapters/` | One directory per upstream provider |
| `src/infra/` | SQLite storage and typed database operations |
| `web/src/` | Dashboard (Svelte and TypeScript) |
| `data/provider-presets.yaml` | Provider preset catalog |
| `docs/` | Design notes, release notes |

## Contributing

Read `AGENTS.md` before changing code. It sets the rules for module boundaries, error handling, locales and the checks above.

## License

MIT. See [LICENSE](LICENSE).
