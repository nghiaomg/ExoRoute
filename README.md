# ExoRoute

One gateway for all your AI tools.

Point Claude Code, Cursor, and your own apps at a single address on your computer. ExoRoute sends each request to the providers you choose, switches to a backup when one fails, and shows you where your usage and spend go.

---

## What you get

**Use the tools you already have**
Claude Code, OpenAI SDKs, Anthropic SDKs, Gemini clients, and other OpenAI-compatible apps all work without changes. Keep the same code and change only the address and key.

**Never stop on a single provider outage**
Group several providers under one model name. If the first one fails or is rate-limited, the request moves to the next. Add many API keys per provider and failing keys are skipped automatically.

**Pick any of 43 providers**
OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek, Groq, Ollama for local models, and many more. Add any OpenAI-compatible or Anthropic-compatible endpoint as your own provider.

**Control models and prices without restarting**
Add models, hide ones you do not use, and set your own prices and limits in a single file. Changes take effect as soon as you save.

**Hand out keys safely**
Give each person or app its own gateway key. Revoke one without affecting the others.

**Let people check their own usage**
The Key Portal lets a key holder see their own requests, models, tokens, and cost. They cannot see anyone else's data or change settings.

**See everything in one dashboard**
Overview of traffic and health, every request with its full details, spend and quota, and a history of settings changes. Nothing to install beyond the one program.

**Keep long sessions running**
Streams stay alive during long responses and can be resumed or cancelled by ID.

---

## Get started in three steps

**1. Run it**

Download the file for your system from [Releases](https://github.com/nghiaomg/ExoRoute/releases), extract it, and start it:

```bash
./exoroute
```

**2. Add a provider**

Open [http://127.0.0.1:8686](http://127.0.0.1:8686). Sign in with the admin password that ExoRoute printed on first start and saved in `~/.exoroute/.env`. Add a provider and paste its API key.

**3. Connect your app**

Create a gateway key (`exo_…`) in the dashboard, then point your tool at ExoRoute:

```bash
# Claude Code
export ANTHROPIC_BASE_URL="http://127.0.0.1:8686"
export ANTHROPIC_AUTH_TOKEN="exo_your_key"
claude
```

```bash
# Any OpenAI-compatible app
curl http://127.0.0.1:8686/v1/chat/completions \
  -H "Authorization: Bearer exo_your_key" \
  -H "Content-Type: application/json" \
  -d '{"model":"your-model","messages":[{"role":"user","content":"Hello"}]}'
```

---

## Providers

| Type | Examples |
| --- | --- |
| Direct APIs | OpenAI, Anthropic, Gemini, DeepSeek, xAI, Mistral, Groq, Cerebras, Together, Fireworks, Moonshot, Zhipu, MiniMax, and more |
| Gateways and local models | OpenRouter, NVIDIA NIM, Ollama, LM Studio, vLLM, OpenCode, and more |
| Accounts you already pay for | OpenAI Codex, Kiro, Cline, Antigravity, Qoder, and more |
| Your own endpoint | Any OpenAI-compatible or Anthropic-compatible URL |

Local providers such as Ollama work on your own machine. Remote providers are always called over HTTPS.

---

## Your data stays with you

- Everything lives in one file on your computer. There is no account to create and no cloud service in between.
- Provider keys are stored encrypted.
- ExoRoute listens only on your own machine by default. To reach it from other devices, put it behind a secure reverse proxy.
- Turning on the optional MCP endpoint lets an assistant check your usage without seeing prompts or responses.

---

## Going further

- **Change the address or port:** set `EXOROUTE_HOST` and `EXOROUTE_PORT`, or pass `--host` and `--port`.
- **Run in the background:** `./exoroute -d` (Linux and macOS).
- **Keep your data somewhere else:** set `EXOROUTE_DATA_DIR`.
- **Check your setup before starting:** `./exoroute --check`.
- **Customize models and prices:** edit `~/.exoroute/providers.yaml`.
- **Upgrading from an older install:** ExoRoute imports your old data once on first start and leaves the original untouched.

Full reference and contributor notes are in [`docs/`](docs/) and [`AGENTS.md`](AGENTS.md).

---

## Build it yourself

```bash
cd web && npm ci && npm run build && cd ..
cargo build --locked --release
```

## License

MIT. See [LICENSE](LICENSE).
