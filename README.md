# ExoRoute

**A local-first AI gateway in a single Rust binary.**  
Route OpenAI, Anthropic, and Responses API traffic across **43 built-in providers** with automatic failover, `providers.yaml` hot-reload, and an embedded dashboard — no Docker, no Postgres, no Redis.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Rust](https://img.shields.io/badge/Built%20with-Rust-orange.svg)](#build-from-source)
[![Releases](https://img.shields.io/github/v/release/nghiaomg/ExoRoute)](https://github.com/nghiaomg/ExoRoute/releases)

```text
Claude Code / Cursor / OpenAI SDK / Anthropic SDK
                       │
                       ▼  (127.0.0.1:8686)
               ┌───────────────────┐
               │     ExoRoute      │  ← One Rust binary, embedded SQLite
               │  • Failover       │  ← Dashboard served from the binary
               │  • Key Portal     │  ← Live providers.yaml reload
               └─────────┬─────────┘
                         │
      ┌──────────────────┼──────────────────┐
      ▼                  ▼                  ▼
  Cloud APIs       Hosted Gateways    OAuth / Local
 (OpenAI, ...)    (OpenRouter, ...)  (Ollama, Codex, ...)
```

---

## Why ExoRoute?

- **One gateway, four client API formats:** `/v1/chat/completions`, `/v1/responses`, `/v1/messages`, and the Gemini `/v1beta/models/{model}:generateContent` (streaming with `alt=sse`) with automatic protocol and SSE translation.
- **Failure-aware routing:** Combine providers into model aliases (combos) with automatic failover and unlimited API keys per provider; rate-limited or failing keys are rotated out without manual intervention.
- **Live model control:** Edit `~/.exoroute/providers.yaml` for zero-restart model and pricing changes; OpenCode Go/Zen models are auto-discovered upstream.
- **Long-session stability:** Protocol-aware SSE keep-alive (`event: ping` for Claude Code), token/cache accounting, cost estimates, and optional stream continuity across client disconnects.
- **Scoped Key Portal:** Issue `exo_...` keys so teammates can inspect only their own usage, cost, and request logs — isolated from all admin routes.

---

## Cold-Start Footprint

Measured from process launch to TCP port ready on the same machine:

| Metric | ExoRoute | 9router | OmniRoute |
| --- | ---: | ---: | ---: |
| Port ready (cold start) | **1.208 s** | 7.732 s (6.4× slower) | 6.221 s (5.1× slower) |
| Working set (RAM) | **26.4 MiB** | 164.8 MiB | 524.5 MiB |
| Private bytes | **15.0 MiB** | 166.0 MiB | 565.4 MiB |
| Peak startup CPU | **0.134%** | 7.517% | 11.150% |

---

## Quick Start

### 1. Install and run

```bash
npm install -g exoroute
exoroute
```

Prebuilt binaries for Linux, macOS, and Windows are on [GitHub Releases](https://github.com/nghiaomg/ExoRoute/releases). Open [http://127.0.0.1:8686](http://127.0.0.1:8686), sign in, add a provider, create a model combo, and generate a gateway key (`exo_...`).

### 2. Connect your tools

Claude Code (Anthropic Messages API):

```bash
export ANTHROPIC_BASE_URL="http://127.0.0.1:8686"
export ANTHROPIC_AUTH_TOKEN="exo_your_gateway_key"
claude
```

OpenAI SDK / curl (Chat Completions API):

```bash
curl http://127.0.0.1:8686/v1/chat/completions \
  -H "Authorization: Bearer exo_your_gateway_key" \
  -H "Content-Type: application/json" \
  -d '{"model":"coding-model","messages":[{"role":"user","content":"Hello"}]}'
```

Supported endpoints: `POST /v1/chat/completions` · `POST /v1/responses` · `POST /v1/messages` · `GET /v1/models` · `POST /v1beta/models/{model}:generateContent` · `POST /v1beta/models/{model}:streamGenerateContent?alt=sse` · `GET /v1beta/models`. Gemini clients authenticate with `x-goog-api-key`; a route must list `google_generate_content` in its accepted protocols. Local API documentation is served at `/docs`.

---

## Dashboard Tour

The dashboard is embedded in the binary and served at `http://127.0.0.1:8686`.

**Overview:** switch time ranges and themes; the traffic chart and provider health update in place.

![Overview: switching time ranges and themes](assets/readme/overview.gif)

**Requests:** open any request to inspect its request, response, headers, and timing.

![Requests: opening a request detail drawer](assets/readme/requests.gif)

**API keys:** create a gateway key (`exo_...`) for a client or teammate in a drawer.

![API keys: creating a key in a drawer](assets/readme/api-keys.gif)

---

## Provider Coverage (43 Built-in + Custom)

| Category | Count | Highlights |
| --- | ---: | --- |
| Cloud APIs | 23 | OpenAI, Anthropic, Gemini, DeepSeek, xAI, Mistral, Groq, Cerebras, Perplexity, DashScope, Together, Fireworks, Moonshot, Zhipu, MiniMax, Azure OpenAI, Vertex AI, GitHub Models |
| Gateways & Local | 10 | OpenRouter, OpenCode Go/Zen, NVIDIA NIM, Kilo Gateway, Command Code, Ollama, LM Studio, vLLM, Devin CLI |
| OAuth / Subscription | 9 | OpenAI Codex, Antigravity, Kilo Code, Qoder, Kiro, Cline, ClinePass, Muse |
| Custom | +∞ | Any OpenAI- or Anthropic-compatible HTTP endpoint |

---

## Live Model & Pricing Overlay (`providers.yaml`)

ExoRoute generates a starter `~/.exoroute/providers.yaml` on first boot and never overwrites it. Use it to add models, hide defaults, or override pricing and limits without waiting for a release:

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

Invalid YAML is rejected safely while the last known-good catalog stays active; a valid edit is swapped in immediately (or press `r` + Enter in the terminal).

---

## Configuration

| Environment Variable | Default | Description |
| --- | --- | --- |
| `EXOROUTE_HOST` | `127.0.0.1` | Bind address (non-loopback binds are rejected) |
| `EXOROUTE_PORT` | `8686` | Listen port |
| `EXOROUTE_DATA_DIR` | `~/.exoroute` | Data directory for config and database |
| `EXOROUTE_DATABASE_PATH` | `<data_dir>/exoroute.sqlite3` | SQLite database file. A path ending in `.lmdb` maps to the `.sqlite3` file with the same name |
| `EXOROUTE_MASTER_KEY` | (auto-generated) | Master encryption key for stored provider credentials |
| `EXOROUTE_ADMIN_KEY` | (auto-generated) | Initial admin authentication secret |
| `EXOROUTE_ALLOW_PRIVATE_PROVIDER_URLS` | `false` | Allow routing to localhost/private-IP upstreams |
| `EXOROUTE_TRUST_PROXY_HEADERS` | `false` | Trust `X-Forwarded-For` from a loopback reverse proxy |
| `EXOROUTE_MCP_ENABLED` | `false` | Serve the read-only MCP endpoint at `/mcp`, scoped to each gateway key |

### CLI flags

Every flag has a short form. Command line values win over environment, `.env`, and defaults.

| Short | Long | Default |
| --- | --- | --- |
| `-H` | `--host <ADDR>` | `127.0.0.1` |
| `-p` | `--port <PORT>` | `8686` |
| `-D` | `--data-dir <PATH>` | `~/.exoroute` |
| `-b` | `--database <PATH>` | `<data_dir>/exoroute.sqlite3` |
| `-l` | `--log-level <FILTER>` | `RUST_LOG` |
| `-t` | `--trust-proxy-headers` | `false` |
| `-a` | `--allow-private-provider-urls` | `false` |
| `-d` | `--detach` | — |
| `-P` | `--pid-file [PATH]` | `~/.exoroute/exoroute.pid` |
| `-c` | `--check` | — |
| `-h` | `--help` | — |
| `-V` | `--version` | — |

`./exoroute -d` starts in the background and writes the PID to `~/.exoroute/exoroute.pid`. Pass `-P /path/to/pid` (or `--pid-file`) to use another location.

### One instance per port

Each listen port has one owner. Starting ExoRoute on a port already held by an ExoRoute instance stops that recorded process first, then replaces it. The per-port record lives at `~/.exoroute/exoroute-<port>.pid`; a foreign process holding the port is reported and never killed. Use `-p <another port>` with a separate `--data-dir` or `--database` to run independent instances side by side; one process owns each database file.

### Request history storage

The Requests page can jump to a numbered page, and its filters search the retained history. Older requests can be viewed using the **All** time range. The configured request log retention days and row limit still determine which requests remain available.

The database is one SQLite file in WAL mode, owned by one process at a time. It stores configuration, encrypted provider credentials, API keys, request logs and indexes. Request payloads are compressed with Zstandard; once enough requests exist, a compression dictionary is trained from them. Commits use `synchronous=NORMAL`: a power loss can drop the last few committed writes, but cannot corrupt the database. The clear-history operation deletes request rows.

Keep the database directory on a local filesystem. ExoRoute refuses symlinked database files and creates `-wal` and `-shm` files with owner-only permissions.

Upgrading from an LMDB installation: when `exoroute.sqlite3` does not exist and a legacy `exoroute.lmdb` directory sits beside it, ExoRoute imports that directory once at startup. The import copies every table into a temporary file, checks each table's row count and SHA-256 digest against the source, then renames the file into place. The import is not resumable: an interrupted import starts again from the beginning. The LMDB directory is only read and is never modified or deleted, so it remains a backup. A legacy store with an unknown storage version is refused, and no database file is published. The master key and provider credentials carry over unchanged.

LMDB import is scheduled for removal in the next release. Upgrade through this release before then, and keep the `exoroute.lmdb` directory until the SQLite database has been verified.

Use the dashboard export/import for a portable backup, or stop ExoRoute before copying the entire database environment directory (including `request-packs/`). Keep the existing master key separately to restore encrypted provider credentials. Older binaries cannot open the new live storage layout. Compression savings depend on the request mix and the size of the indexes.


### MCP endpoint

With `EXOROUTE_MCP_ENABLED=true`, ExoRoute serves a read-only [Model Context Protocol](https://modelcontextprotocol.io) endpoint at `POST /mcp`. Each client authenticates with one of its own gateway API keys and sees only that key's data. The tools are:

- `get_usage`: request, token, spend and model totals for the last `24h`, `7d` or `30d`.
- `list_recent_requests`: up to 64 recent requests with metadata only. Prompts and responses are never returned.

The endpoint speaks Streamable HTTP with JSON responses and supports protocol revisions `2025-11-25` and `2025-06-18`. It refuses any request that carries an `Origin` header, so browsers cannot call it. Batch requests and the GET and DELETE methods are refused. The newest protocol revision has not been checked against its official text.

Example client configuration, with a placeholder key:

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

### Reverse Proxy Note (A14-10)

`EXOROUTE_TRUST_PROXY_HEADERS=true` accepts `X-Forwarded-For` **only when the direct TCP peer is loopback** (`127.0.0.1` or `::1`). The value must be exactly one valid IP address: header chains (multiple header lines or comma-separated lists) are rejected and the peer address is used instead. If you put ExoRoute behind a TLS reverse proxy on the same host, that proxy **must overwrite** `X-Forwarded-For` with the real client address (for nginx: `proxy_set_header X-Forwarded-For $remote_addr;`) rather than appending to a client-supplied value — otherwise a client can spoof the address used for per-client rate limits and session checks. Leave the setting off for direct connections.

---

## Build from Source

The Rust binary embeds the compiled dashboard from `web/dist`, so build the frontend first. Then run the applicable checks:

```bash
cd web && npm ci && npm run check && npm run build && cd ..
cargo build --locked --release

cargo fmt --all -- --check
cargo clippy --workspace --all-targets --all-features -- -D warnings
cargo test --workspace --all-features
cd web && npm test && cd ..
node scripts/check_source_boundaries.mjs
```

---

## Links & License

- Dashboard: [http://127.0.0.1:8686](http://127.0.0.1:8686) · API docs: [http://127.0.0.1:8686/docs](http://127.0.0.1:8686/docs)
- Releases: [https://github.com/nghiaomg/ExoRoute/releases](https://github.com/nghiaomg/ExoRoute/releases)
- License: [MIT](LICENSE)
