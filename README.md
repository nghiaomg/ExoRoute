<p align="center">
  <img src="assets/logo.svg" alt="ExoRoute" width="260">
</p>

<p align="center">
  <strong>One gateway for all your AI tools.</strong><br>
  Send every request to the providers you choose, fail over when one goes down, and see exactly where your usage goes.
</p>

<p align="center">
  <a href="https://github.com/nghiaomg/ExoRoute/releases"><img src="https://img.shields.io/github/v/release/nghiaomg/ExoRoute?label=release" alt="Release"></a>
  <a href="https://github.com/nghiaomg/ExoRoute/actions/workflows/ci.yml"><img src="https://github.com/nghiaomg/ExoRoute/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-555" alt="Platforms">
  <img src="https://img.shields.io/badge/license-MIT-green" alt="License: MIT">
</p>

<p align="center">
  <a href="#get-started"><strong>Get started</strong></a> ·
  <a href="#what-you-get"><strong>Features</strong></a> ·
  <a href="#providers"><strong>Providers</strong></a> ·
  <a href="#your-data-stays-with-you"><strong>Privacy</strong></a> ·
  <a href="#going-further"><strong>Configuration</strong></a> ·
  <a href="https://github.com/nghiaomg/ExoRoute/releases"><strong>Download</strong></a>
</p>

<p align="center">
  <img src="assets/readme/overview.gif" alt="Dashboard overview" width="900">
</p>

---

## What you get

| | |
| --- | --- |
| **Use the tools you have** | Claude Code, OpenAI and Anthropic SDKs, Gemini clients and other OpenAI-compatible apps work unchanged. Change the address and key, nothing else. |
| **Keep working through outages** | Group providers under one model name. When one fails or is rate-limited, the request moves to the next. Failing API keys are skipped automatically. |
| **Choose from 43 providers** | Direct APIs, gateways, local models such as Ollama, and accounts you already pay for. Add any OpenAI-compatible or Anthropic-compatible endpoint. |
| **Control models and prices** | Add models, hide the ones you do not use, and set your own prices and limits in one file. Changes apply as soon as you save. |
| **Hand out keys safely** | Give each person or app its own gateway key. Revoke one without touching the rest. |
| **Let people check their own usage** | The Key Portal shows a key holder their requests, models, tokens and cost. It never shows anyone else's data. |
| **See everything in one place** | Traffic and health at a glance, every request with full details, spend and quota, and a history of settings changes. |
| **Keep long responses alive** | Streams survive long answers and can be resumed or cancelled by ID. |

---

## Get started

**1. Download and run**

Get the file for your system from [Releases](https://github.com/nghiaomg/ExoRoute/releases), extract it, and start it:

```bash
./exoroute
```

**2. Add a provider**

Open [http://127.0.0.1:8686](http://127.0.0.1:8686) and sign in with the admin password. ExoRoute prints it on first start and saves it in `~/.exoroute/.env`. Add a provider and paste its API key.

**3. Connect your app**

Create a gateway key (`exo_…`) in the dashboard and point your tool at ExoRoute.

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

## See it in action

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/readme/requests.gif" alt="Requests page" width="100%"><br>
      <sub><b>Requests</b>: watch live traffic and failover, and open any request for its details</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/readme/api-keys.gif" alt="API keys page" width="100%"><br>
      <sub><b>API keys</b>: create a key for a person or app in a few clicks</sub>
    </td>
  </tr>
</table>

---

## Providers

| Type | Examples |
| --- | --- |
| Direct APIs | OpenAI, Anthropic, Gemini, DeepSeek, xAI, Mistral, Groq, Cerebras, Together, Fireworks, Moonshot, Zhipu, MiniMax, and more |
| Gateways and local models | OpenRouter, NVIDIA NIM, Ollama, LM Studio, vLLM, OpenCode, and more |
| Accounts you already pay for | OpenAI Codex, Kiro, Cline, Antigravity, Qoder, and more |
| Your own endpoint | Any OpenAI-compatible or Anthropic-compatible URL |

Local providers such as Ollama run on your own machine. Remote providers are always called over HTTPS.

---

## Your data stays with you

- Everything lives in one file on your computer. There is no account to create and no cloud service in between.
- Provider keys are stored encrypted.
- ExoRoute listens only on your own machine by default. To reach it from other devices, put it behind a secure reverse proxy.
- The optional MCP endpoint lets an assistant check your usage without seeing prompts or responses.

---

## Going further

- **Change the address or port:** set `EXOROUTE_HOST` and `EXOROUTE_PORT`, or pass `--host` and `--port`.
- **Run in the background:** `./exoroute -d` (Linux and macOS).
- **Move your data:** set `EXOROUTE_DATA_DIR`.
- **Reach ExoRoute by another name:** if you open the dashboard through a reverse proxy or a LAN address, add that host name to `EXOROUTE_ALLOWED_HOSTS` (comma-separated, no port). Other Host values are refused with 421, which protects against DNS rebinding.
- **Check your setup before starting:** `./exoroute --check`.
- **Customize models and prices:** edit `~/.exoroute/providers.yaml`.
- **Upgrading from a release before 0.2.9:** install 0.2.9 and start it once so it imports your data, then install the current release.

Full reference and contributor notes are in [`docs/`](docs/) and [`AGENTS.md`](AGENTS.md).

---

## Build from source

```bash
cd web && npm ci && npm run build && cd ..
cargo build --locked --release
```

## License

MIT. See [LICENSE](LICENSE).
