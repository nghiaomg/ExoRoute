# MCP and A2A: needs assessment

Status: Option 1 is implemented as a read-only MCP endpoint, scoped to each gateway key and off by default (`EXOROUTE_MCP_ENABLED=true`). A2A is not implemented. The answers taken and the questions still open are in [Decisions](#decisions).

Assessed at `6f6ec97` on `develop`, 2026-12-31. The implementation is described in [What was built](#what-was-built).

## Verification state

| Item | State |
|---|---|
| ExoRoute has no MCP or A2A code, routes or discovery card | **Verified.** Search over `src/` and `web/src/` for `mcp`, `a2a`, `agent card` and `jsonrpc` finds only the Devin ACP client (below). The README does not mention either protocol. |
| Gateway authenticates with `Authorization` or `x-goog-api-key` | **Verified**, `src/gateway/auth.rs:16-25`. |
| Origin headers are checked only in admin code | **Verified.** Matches are in `src/admin/cookie_policy.rs`, `src/admin/sessions/`, `src/admin/key_portal/` and `src/admin/provider_api_key_auth/`. None in `src/gateway/`. |
| Listener defaults to loopback | **Verified**, `src/config/mod.rs:65` (`EXOROUTE_HOST` defaults to `127.0.0.1`). |
| A JSON-RPC 2.0 client already exists | **Verified**, `src/provider_adapters/devin_cli/acp.rs:1-5` and `:139-237`. Newline-delimited JSON-RPC over child stdio. |
| MCP latest stable revision is `2026-07-28`, after a `2026-05-29` release candidate | **Unverified.** Third-party posts and search snippets only. `modelcontextprotocol.io` does not resolve from this sandbox (DNS `ENOTFOUND`), so the official changelog could not be read. |
| `2026-07-28` Streamable HTTP: no `Mcp-Session-Id`, mandatory `Origin` checks answered with HTTP 403, `MCP-Protocol-Version` on every POST | **Unverified.** Same sources. Every decision below that depends on these points says so. |
| A2A version, Agent Card path and protocol bindings | **Unverified, and sources conflict.** Most results place the card at `/.well-known/agent-card.json`; one card uses `/.well-known/agent.json`. One card reports `protocolVersion` `0.3.0`; a paper describes a 1.0.0 definition. `a2a-protocol.org` does not resolve from this sandbox. |

The two specification hosts are outside the session's network allowlist. Allowing them would let a later pass read the official text. That is an environment decision for the owner.

## What each protocol would mean for ExoRoute

- **MCP** exposes tools to an agent over JSON-RPC. ExoRoute can act as an MCP *server* (agents read gateway state through tools) or as an MCP *client* (the gateway calls external tool servers). Only the server role fits the gateway's trust model.
- **A2A** lets agents discover one another through an Agent Card and then exchange tasks. ExoRoute could publish combos as agents.

## Option 1: MCP server with read-only tools (recommended scope)

Candidate tools, all reads of data that already exists:

- quota overview (`GET /api/v1/admin/provider-quotas`, added on this branch)
- per-credential usage snapshots
- provider health
- rollup statistics
- model catalogue

Why it fits:

- The reads already exist. No new telemetry is collected.
- If the `2026-07-28` stateless design is confirmed, the server needs no session table. That matches the rule that one process owns the SQLite database. Without it, the server needs a session store with bounded lifetime, which is new state.

Risks and gaps:

- **No Origin validation exists on the gateway.** A Streamable HTTP endpoint on a loopback listener can still be reached from a browser, so DNS rebinding is a concern regardless of the spec. Origin checking would be new code under `src/gateway/`.
- **Data scope.** Quota and rollup data cover every key and provider. Results must be filtered by the caller's `ApiKeyScope`, the same scope model that `seed_api_key_with_scope` in `src/support/test_support.rs` exercises. Restricting the tool set to admin sessions is the simpler alternative.
- **Authorization.** The MCP authorization model is OAuth-based. A client that runs OAuth discovery will not authenticate with a plain ExoRoute bearer key. Whether that matters depends on which MCP clients must connect. This is unverified.
- **Remote use** needs a TLS reverse proxy, as every ExoRoute endpoint does. The service has no TLS of its own.
- **Dashboard toggle.** A default-off setting, like output styles, would need strings in all 12 locales.

Scope: one feature module with its routes and tests, plus an optional settings toggle. Medium.

## Option 2: MCP client (gateway calls external tool servers)

Not recommended as an integration step. The gateway would run third-party tool calls inside a model request. That requires egress validation and DNS pinning per tool server, since provider destinations are untrusted under AGENTS.md. It also requires a bounded tool-call loop with cancellation. Tool calls can have side effects, so they cannot be retried safely. This is a separate product decision.

## Option 3: A2A server (publish combos as agents)

Deferred. The blockers are:

- **The spec is unverified.** Card path, version and bindings conflict across sources (see the table).
- **Tasks need durable storage.** An A2A task outlives one HTTP request and has states, history and streaming. That needs a new table with retention bounds, a bounded streaming buffer, and cancellation that releases every resource.
- **The mapping is ambiguous.** A combo is a routing group, not an agent with skills. Choosing a combo's skills (its models, its protocols) is a product decision.
- **Discovery leaks topology.** A public Agent Card would expose combo names. The card would have to require authentication or carry only minimal data.

## Option 4: A2A client

Out of scope for a gateway.

## Shared code

The only JSON-RPC implementation is the Devin ACP client inside `src/provider_adapters/devin_cli/`. Feature boundaries forbid an MCP module from importing it. Sharing requires moving the framing into `src/support/` first, which changes Devin code and needs its own review.

## What was built

- **Endpoint.** `POST /mcp` only. Every other method returns 405. The server issues no `Mcp-Session-Id`: each request stands alone, so no session table exists.
- **Authentication.** `Authorization: Bearer <gateway key>` (or `x-api-key`, `x-goog-api-key`), through the gateway key middleware. That middleware supplies the per-key rate limit and the in-flight bound, so the endpoint shares both with `/v1`.
- **Origin.** A request that carries any `Origin` header gets 403 before authentication. The allowlist is empty, so browsers cannot reach the endpoint. The check lives in `src/mcp/`, not `src/gateway/`, so the feature boundary holds.
- **Protocol.** Revisions `2025-11-25` and `2025-06-18` are supported. An unsupported `MCP-Protocol-Version` header returns 400. Batches return `-32600`. The body is capped at 64 KiB (413). Content type must be `application/json` (415).
- **Tools.** `get_usage` takes `range` of `24h`, `7d` or `30d`, and returns the key's request, token, spend and model totals. `list_recent_requests` takes `limit` from 1 to 64 and returns metadata rows only, with no request or response content. Both tools are annotated read-only and reject unknown fields.
- **Data scope.** Results come from the caller's key only. The key ID is taken from the authenticated context, never from arguments. A disabled or expired key gets an error result.
- **Shared reads.** The key-holder reads moved to `src/infra/db/api_key_holder.rs` and `src/infra/telemetry/key_statistics.rs`. The key portal and MCP both import them, so MCP does not import from the admin feature.
- **Tests.** Thirteen HTTP-level tests in `src/mcp/tests.rs` cover authentication, Origin refusal, version negotiation, the tool schemas, scoping, bounds and JSON-RPC errors.
- **Not verified.** No real MCP client has connected to the endpoint, and the `2026-07-28` revision has not been checked against the official text (see the table above).

## Decisions

1. **Scope.** Taken: Option 1 only. A2A stays deferred, and its blockers above are unchanged.
2. **Authorization.** Taken: a gateway API key, and only that key's data. The admin-wide candidates (quota overview, provider list, global statistics) are not exposed. No admin credential fits an MCP client, and a static admin key would be a long-lived admin credential. **Decided in [ADR 0002](adr-0002-statistics-coverage-and-admin-mcp.md):** no admin-scoped tier for now. When it is revisited, it uses a separate, revocable, read-only `mcp_admin` credential.
3. **Default state.** Taken: off unless `EXOROUTE_MCP_ENABLED=true`. **Open:** a dashboard toggle, which would need strings in all 12 locales.
4. **Verification.** **Open.** The specification hosts are still unreachable from the sandbox. Allowing them is the owner's environment decision.

## Outstanding verification

| Item | Closes when |
|---|---|
| MCP revision, Streamable HTTP rules, Origin and header requirements | The official changelog and transport page are read directly. |
| A2A version, card path, bindings, card authentication | The official specification is read directly. |
| Which MCP clients must connect, and whether they need OAuth | A named client is tested against a prototype endpoint. |

A unit test cannot close any row above. Only reading the official text or running a real client can.
