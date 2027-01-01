# ExoRoute v0.2.9

Release Date: 2027-01-01

ExoRoute v0.2.9 builds on v0.1.3 with a redesigned key portal and chat page, per-model OpenRouter routing, settings change history, rolling statistics, and Gemini native serving. It also fixes the clippy gate that blocked release builds for v0.2.7, and the Windows test and build failures that blocked v0.2.8.

---

## Highlights

### Key portal
- Redesigned dashboard with Overview, Models and Requests tabs.
- Stacked charts for requests by model, token share by model, cache hit rate and status codes.
- Per-model input, output and cached tokens, with a copy action for model IDs.

### OpenRouter per-model routing
- Each OpenRouter model can save an upstream provider list (`only`) and a fallback setting (`allow_fallbacks`).
- Saved values are sent as the request's `provider` object. Models without a saved value send no `provider` object.
- New admin endpoint: `PUT /api/v1/admin/providers/{id}/models/openrouter-routing`, validated to at most 32 slugs.
- Not included: live OpenRouter verification and `reasoning_details` pass-through.

### Settings and statistics
- Settings change history with dry-run validation.
- Statistics and traffic windows are served from minute rollups.
- Read-only MCP endpoint for per-key usage.

### Providers and protocols
- Gemini `generateContent` is served as a native client protocol.
- `highest_quota` combos route by provider headroom, with a quota overview in the dashboard.
- Providers whose adapter is no longer registered are retired; backup import skips them.

### Chat
- Redesigned chat layout.

---

## Fixes
- The failure banner showed the success rate as the failure rate (6 failures out of 42 requests read as 86% instead of 14%). The published v0.2.8 is affected.
- A request that fails on every target is now logged with the last provider tried, instead of no provider. Rows already stored are not rewritten.
- Overview: combo traffic lists only combos, and model latency covers the selected range.
- Overview redesign: range control on top, one incident summary with a link to the failed requests, ten recent requests with time and provider, and tables that stack on narrow screens.
- A provider with 5% or more failed requests in the range is shown as degraded.
- Dashboard alerts share one style, and Proxies has its own sidebar icon.
- Removed a duplicated `cfg(test)` attribute and gated test-only descriptor items, so `cargo clippy -D warnings` passes in release and CI builds.
- Windows test and build failures: Unix-only detach tests are gated to Unix, and the quota summary test no longer subtracts from the monotonic clock.
- API key page: the expiry column shows "Never" for keys without an expiry, and the unlimited-budget tile shows how many keys have a budget limit.
- API key create and secret drawers use the shared drawer styles, so they sit flush with the screen edges.
- README rewritten and dashboard GIFs refreshed.
- Request IDs stay the same across every attempt of one client request.
- Budget checks fail closed when spend cannot be read.

## Security
- Admin login hardened: failed logins are counted per client IP before the key is checked, refused attempts are logged without secrets, and key portal session cookies are signed with a key derived from the master key.
- Key portal sessions are revoked on logout and expired revocations are swept in bounded batches; logout fails with 503 if the revocation cannot be stored.
- Requests whose `Host` header is not listed in `EXOROUTE_ALLOWED_HOSTS` are refused with 421.
- A Cline sign-in that arrives without an OAuth state is held until you confirm the account on the Providers page; nothing is stored before that.
- API keys with a spend cap handle one request at a time. Parallel requests on such a key get 429 with `Retry-After`; the slot is released when the response ends or the client disconnects.

## Removed
- Freebuff provider.
- LMDB engine, replaced by SQLite; legacy stores are imported.

## Upgrade notes
- Storage moved from LMDB to SQLite. Legacy data is imported on first start and the source is not modified.
- Set `EXOROUTE_ALLOWED_HOSTS` to the host names you use for the dashboard (for example `admin.example.com`) if you reach ExoRoute through a domain name. Requests with any other `Host` value are refused.
- Sign in to the key portal again once after upgrading: its cookie signing key changed.
- Cline accounts connected through a sign-in without an OAuth state must be confirmed on the Providers page before they are stored.
- API keys with a spend cap process requests one at a time.
