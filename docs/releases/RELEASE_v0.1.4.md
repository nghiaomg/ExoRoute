# ExoRoute v0.1.4

Release Date: 2026-12-14

ExoRoute v0.1.4 is a hardening and restructuring release. The dashboard and gateway code were split into single-responsibility feature modules, API-key administration gained pagination, model/token breakdowns and rotation, provider routing gained per-provider pins, and webhook alerting plus a key-portal export surface were completed. This release also clears formatting, test-target compilation, and dependency-advisory findings ahead of a tagged release.

---

## Highlights

### API keys and usage visibility
- Paginated, searchable API-key listing with per-key request totals resolved without N+1 telemetry scans.
- Per-key model, token and cache breakdown statistics endpoint.
- API-key budget caps, expiry enforcement and scoped usage export.
- Key rotation with failover preserved across providers and protocols.

### Provider routing and alerts
- OpenRouter provider-routing panel and per-model provider pins.
- Webhook settings panel for circuit-breaker, budget-threshold and provider-auth alerts.
- Proxy selection shared between the workspace relay, model probes and the public gateway.

### Dashboard structure
- Feature stores for combos, key portal, providers, settings and webhook settings.
- Stacked overview trend chart and top-models alignment fixes.
- Locale catalogs and theme tokens refreshed; obsolete Claude font assets retired.

### Engineering and release hygiene
- Source layout enforced by `scripts/check_source_boundaries.mjs` in CI.
- Release workflow requires the tag to match `Cargo.toml`, `web/package.json` and `npm/package.json`.
- Signed `SHA256SUMS` manifest (Sigstore/Cosign) verified by `install.sh`, `install.ps1` and the npm launcher before installation.

---

## Compatibility and upgrade notes

- No database schema migration is required.
- Existing `~/.exoroute` data, `.env` secrets and provider presets are preserved.
- Admin session behavior and the `/api/v1/admin/*` contract remain backward compatible; legacy route aliases are retained.
- Build from source with Rust 1.88+ and Node.js 22+; dashboard is built before the Rust binary so `web/dist` is embedded.

---

## Full commit history since v0.1.3

- 8cd7961 feat: sync full working tree (backend split, frontend stores, stacked trend chart)
- 979a56f feat: add per-key model token and cache breakdown endpoint
- 71e7a71 fix: top-align combo strategy/alias fields and pin modal footer
- f027466 feat: polish overview top models card alignment and flat controls
- 2dc0c2b feat: eliminate N+1 telemetry scans in API key list
- 9297674 feat: add API key budget caps, expiry enforcement and scoped usage export
- 06414f0 feat: add API key rotation and finish key portal hardening
- bbf915a fix: default new models to provider protocol without YAML edits

See the full `git log v0.1.3..v0.1.4` for the complete list.
